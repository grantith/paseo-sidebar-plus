import { getPaseoClient, type AgentRef, type PluginHostSummary, type PluginPaseoApi, type WorkspaceRef } from "@getpaseo/plugin/client";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useState } from "react";

type Agent = Exclude<Parameters<PluginPaseoApi["agents"]["ref"]>[0], string | AgentRef>;

type Attention = {
  workspaceId: string;
  notice: string | null;
  questions: Set<string>;
  unreadNotice: boolean;
  unreadQuestion: boolean;
};

/** One host's salient events only. Never retain prompts, permission payloads, or metadata. */
class HostAttention {
  private readonly agents = new Map<string, Attention>();
  private active: string | null = null;

  constructor(private readonly publish: (unread: ReadonlySet<string>) => void) {}

  visit(workspaceId: string | null) {
    this.active = workspaceId;
    let changed = false;
    for (const entry of this.agents.values()) {
      if (entry.workspaceId !== workspaceId || !(entry.unreadNotice || entry.unreadQuestion)) continue;
      entry.unreadNotice = entry.unreadQuestion = false;
      changed = true;
    }
    if (changed) this.emit();
  }

  remove(id: string) {
    const previous = this.agents.get(id);
    this.agents.delete(id);
    return !!previous && (previous.unreadNotice || previous.unreadQuestion);
  }

  observe(agent: Agent, baseline: boolean): boolean {
    if (!agent.workspaceId || agent.internal || agent.background || agent.archivedAt) return this.remove(agent.id);
    const previous = this.agents.get(agent.id);
    const wasUnread = !!previous && (previous.unreadNotice || previous.unreadQuestion);
    // Finished and failed already have native read state. Remember that we visited this particular
    // notice even if another agent/tab in the workspace still has native attention outstanding.
    const notice = agent.requiresAttention && (agent.attentionReason === "finished" || agent.attentionReason === "error")
      ? `${agent.attentionReason}:${agent.attentionTimestamp ?? ""}` : null;
    const away = this.active !== agent.workspaceId;
    const unreadNotice = away && notice !== null && (notice !== previous?.notice || previous.unreadNotice);
    let unreadQuestion = away && !!previous?.unreadQuestion;
    if (!notice && !agent.pendingPermissions.length && !unreadQuestion) return this.remove(agent.id);
    const questions = new Set<string>();
    for (const request of agent.pendingPermissions) {
      if (request.kind !== "question") continue;
      questions.add(request.id);
      // Native pending permissions are waiting state, not a receipt. Seed existing requests on
      // hydrate; only a newly observed question while away should light the mark.
      if (away && !baseline && !previous?.questions.has(request.id)) unreadQuestion = true;
    }
    if (notice || questions.size || unreadQuestion) {
      this.agents.set(agent.id, { workspaceId: agent.workspaceId, notice, questions, unreadNotice, unreadQuestion });
    } else {
      this.agents.delete(agent.id);
    }
    return wasUnread !== (unreadNotice || unreadQuestion) || (wasUnread && previous?.workspaceId !== agent.workspaceId);
  }

  prune(present: ReadonlySet<string>) {
    let changed = false;
    for (const id of this.agents.keys()) if (!present.has(id)) changed = this.remove(id) || changed;
    return changed;
  }

  emit() {
    const unread = new Set<string>();
    for (const entry of this.agents.values()) {
      if (entry.unreadNotice || entry.unreadQuestion) unread.add(entry.workspaceId);
    }
    this.publish(unread);
  }
}

function HostObserver({ hostId, activeId, online, publish }: {
  hostId: string;
  activeId: string | null;
  online: boolean;
  publish(hostId: string, unread: ReadonlySet<string> | null): void;
}) {
  const [attention] = useState(() => new HostAttention((unread) => publish(hostId, unread)));
  useLayoutEffect(() => attention.visit(activeId), [attention, activeId]);
  useEffect(() => () => publish(hostId, null), [hostId, publish]);
  useEffect(() => {
    if (!online) return;
    let disposed = false;
    let revision = 0;
    let liveDuringPaging: Set<string> | null = null;
    let hydratedDuringPaging: Set<string> | null = null;
    let release: (() => void) | undefined;
    const agents = getPaseoClient(hostId).agents;
    const options = { filter: { includeArchived: false }, sort: [{ key: "created_at" as const, direction: "asc" as const }] };
    const report = (error: unknown) => console.error(`[sidebar-plus] agent attention feed failed for host ${hostId}`, error);
    void agents.list({ ...options, subscribe: {} }).then(({ subscription }) => {
      const close = () => { void subscription.release().catch(report); };
      if (disposed) { close(); return; }
      release = close;
      const unsubscribe = subscription.subscribe({
        snapshot: async (first) => {
          const snapshotRevision = ++revision;
          const live = new Set<string>();
          liveDuringPaging = live;
          const present = new Set<string>();
          hydratedDuringPaging = present;
          let page: Pick<typeof first, "entries" | "pageInfo"> = first;
          try {
            while (!disposed && snapshotRevision === revision) {
              let changed = false;
              for (const { agent } of page.entries) {
                present.add(agent.id);
                if (!live.has(agent.id)) changed = attention.observe(agent, true) || changed;
              }
              const cursor = page.pageInfo.nextCursor;
              if (!cursor) {
                for (const id of live) present.add(id);
                changed = attention.prune(present) || changed;
              }
              if (changed) attention.emit();
              if (!cursor) break;
              page = await agents.list({ ...options, page: { limit: 200, cursor } });
            }
          } catch (error) { if (!disposed) report(error); }
          finally {
            if (revision === snapshotRevision) liveDuringPaging = hydratedDuringPaging = null;
          }
        },
        update: (message) => {
          if (disposed || message.type !== "agent_update") return;
          const update = message.payload;
          const id = update.kind === "upsert" ? update.agent.id : update.agentId;
          // An update for a not-yet-hydrated page is our first look at that agent, not proof
          // that its pending question just arrived.
          const baseline = !!hydratedDuringPaging && !hydratedDuringPaging.has(id) && !liveDuringPaging?.has(id);
          liveDuringPaging?.add(id);
          if (update.kind === "upsert" ? attention.observe(update.agent, baseline) : attention.remove(id)) attention.emit();
        },
      });
      release = () => { unsubscribe(); close(); };
    }).catch(report);
    return () => { disposed = true; release?.(); };
  }, [hostId, online, attention]);
  return null;
}

const UnreadContext = createContext<ReadonlyMap<string, ReadonlySet<string>>>(new Map());

export function WorkspaceUnreadFeed({ hosts, activeWorkspace, children }: {
  hosts: readonly PluginHostSummary[];
  activeWorkspace: WorkspaceRef | null;
  children: ReactNode;
}) {
  const [byHost, setByHost] = useState<ReadonlyMap<string, ReadonlySet<string>>>(() => new Map());
  const publish = useCallback((hostId: string, unread: ReadonlySet<string> | null) => {
    setByHost((current) => {
      if (!unread?.size && !current.has(hostId)) return current;
      const next = new Map(current);
      if (unread?.size) next.set(hostId, unread);
      else next.delete(hostId);
      return next;
    });
  }, []);
  return (
    <UnreadContext.Provider value={byHost}>
      {hosts.map(({ serverId, status }) => (
        <HostObserver key={serverId} hostId={serverId} online={status === "online"}
          activeId={activeWorkspace?.hostId === serverId ? activeWorkspace.id : null} publish={publish} />
      ))}
      {children}
    </UnreadContext.Provider>
  );
}

export function useWorkspaceUnread(reference: WorkspaceRef): boolean {
  return useContext(UnreadContext).get(reference.hostId)?.has(reference.id) ?? false;
}

export function useUnreadWorkspaces(): ReadonlyMap<string, ReadonlySet<string>> {
  return useContext(UnreadContext);
}
