import { getPaseoClient, type AgentRef, type PluginHostSummary, type PluginPaseoApi, type WorkspaceRef } from "@getpaseo/plugin/client";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useState } from "react";

type Agent = Exclude<Parameters<PluginPaseoApi["agents"]["ref"]>[0], string | AgentRef>;

type WorkspaceActivity = ReadonlyMap<string, ReadonlyMap<string, number>>;

type AgentActivity = {
  workspaceId: string | undefined;
  parentId: string | null;
  timestamp: number | null;
};

class HostActivity {
  private readonly agents = new Map<string, AgentActivity>();

  constructor(private readonly hostId: string) {}

  observe(agent: Agent): boolean {
    if (agent.internal || agent.background || agent.archivedAt) return this.remove(agent.id);
    // The directory carries labels and updatedAt. Paseo 0.17.3 derives its plugin snapshot's
    // parentAgentId and lastActivityAt from these same fields.
    const parentHost = agent.labels["paseo.parent-server-id"]?.trim();
    const parentId = !parentHost || parentHost === this.hostId
      ? agent.labels["paseo.parent-agent-id"]?.trim() || null : null;
    const parsed = Date.parse(agent.updatedAt);
    const timestamp = Number.isFinite(parsed) ? parsed : null;
    const workspaceId = agent.workspaceId;
    if (!workspaceId && !parentId) return this.remove(agent.id);
    const previous = this.agents.get(agent.id);
    if (previous?.workspaceId === workspaceId && previous?.parentId === parentId && previous?.timestamp === timestamp) return false;
    this.agents.set(agent.id, { workspaceId, parentId, timestamp });
    return true;
  }

  remove(id: string): boolean {
    return this.agents.delete(id);
  }

  prune(present: ReadonlySet<string>): boolean {
    let changed = false;
    for (const id of this.agents.keys()) if (!present.has(id)) changed = this.remove(id) || changed;
    return changed;
  }

  clear() {
    this.agents.clear();
  }

  rollup(): ReadonlyMap<string, number> {
    const byWorkspace = new Map<string, number>();
    const propagated = new Map<string, number>();
    for (const [id, { timestamp }] of this.agents) {
      if (timestamp === null) continue;
      let nextId: string | null = id;
      while (nextId) {
        const agent = this.agents.get(nextId);
        // An equal or newer timestamp already followed this path. This also stops cycles.
        if (!agent || (propagated.get(nextId) ?? -Infinity) >= timestamp) break;
        propagated.set(nextId, timestamp);
        if (agent.workspaceId && (byWorkspace.get(agent.workspaceId) ?? -Infinity) < timestamp) {
          byWorkspace.set(agent.workspaceId, timestamp);
        }
        nextId = agent.parentId;
      }
    }
    return byWorkspace;
  }
}

type InboxEvent = { reason: "question" | "approval" | "finished" | "failed" | "questionUpdate"; at: number };
export type InboxEntry = { pending: InboxEvent | null; unread: InboxEvent | null };
type HostInbox = ReadonlyMap<string, InboxEntry>;
type Attention = {
  workspaceId: string;
  notice: string | null;
  questions: Set<string>;
  pending: InboxEvent | null;
  unreadNotice: InboxEvent | null;
  unreadQuestion: InboxEvent | null;
};

function sameEvent(previous: InboxEvent | null | undefined, next: InboxEvent | null): boolean {
  return next === null ? !previous : previous?.reason === next.reason && previous.at === next.at;
}

/** One host's salient events only. Never retain prompts, permission payloads, or metadata. */
class HostAttention {
  private readonly agents = new Map<string, Attention>();
  private active: string | null = null;

  constructor(private readonly publish: (inbox: HostInbox) => void) {}

  visit(workspaceId: string | null) {
    this.active = workspaceId;
    let changed = false;
    for (const entry of this.agents.values()) {
      if (entry.workspaceId !== workspaceId || !(entry.unreadNotice || entry.unreadQuestion)) continue;
      entry.unreadNotice = entry.unreadQuestion = null;
      changed = true;
    }
    if (changed) this.emit();
  }

  remove(id: string) {
    const previous = this.agents.get(id);
    this.agents.delete(id);
    return !!(previous?.pending || previous?.unreadNotice || previous?.unreadQuestion);
  }

  observe(agent: Agent, baseline: boolean): boolean {
    if (!agent.workspaceId || agent.internal || agent.background || agent.archivedAt) return this.remove(agent.id);
    const previous = this.agents.get(agent.id);
    // Finished and failed already have native read state. Remember that we visited this particular
    // notice even if another agent/tab in the workspace still has native attention outstanding.
    const reason = agent.requiresAttention ? agent.attentionReason : null;
    const result = reason === "finished" || reason === "error" ? reason : null;
    const notice = result === null ? null : `${result}:${agent.attentionTimestamp ?? ""}`;
    const timestamp = Date.parse(agent.attentionTimestamp ?? agent.updatedAt);
    const at = Number.isFinite(timestamp) ? timestamp : -Infinity;
    const away = this.active !== agent.workspaceId;
    const unreadNotice: InboxEvent | null = away && result !== null && (notice !== previous?.notice || previous?.unreadNotice)
      ? { reason: result === "finished" ? "finished" : "failed", at } : null;
    let unreadQuestion = away ? previous?.unreadQuestion ?? null : null;
    const questions = new Set<string>();
    for (const request of agent.pendingPermissions) {
      if (request.kind !== "question") continue;
      questions.add(request.id);
      // Native pending permissions are waiting state, not a receipt. Seed existing requests on
      // hydrate; only a newly observed question while away should light the mark.
      if (away && !baseline && !previous?.questions.has(request.id)) unreadQuestion = { reason: "questionUpdate", at };
    }
    const pending: InboxEvent | null = agent.pendingPermissions.length
      ? { reason: questions.size ? "question" : "approval", at } : null;
    if (notice || pending || unreadQuestion) {
      this.agents.set(agent.id, { workspaceId: agent.workspaceId, notice, questions, pending, unreadNotice, unreadQuestion });
    } else {
      this.agents.delete(agent.id);
    }
    return !sameEvent(previous?.pending, pending) || !sameEvent(previous?.unreadNotice, unreadNotice)
      || !sameEvent(previous?.unreadQuestion, unreadQuestion)
      || (!!(pending || unreadNotice || unreadQuestion) && previous?.workspaceId !== agent.workspaceId);
  }

  prune(present: ReadonlySet<string>) {
    let changed = false;
    for (const id of this.agents.keys()) if (!present.has(id)) changed = this.remove(id) || changed;
    return changed;
  }

  emit() {
    const inbox = new Map<string, InboxEntry>();
    for (const { workspaceId, pending, unreadNotice, unreadQuestion } of this.agents.values()) {
      if (!pending && !unreadNotice && !unreadQuestion) continue;
      const previous = inbox.get(workspaceId);
      const unread = unreadQuestion && (!unreadNotice || unreadQuestion.at > unreadNotice.at) ? unreadQuestion : unreadNotice;
      inbox.set(workspaceId, {
        pending: pending && (!previous?.pending || pending.at > previous.pending.at) ? pending : previous?.pending ?? null,
        unread: unread && (!previous?.unread || unread.at > previous.unread.at) ? unread : previous?.unread ?? null,
      });
    }
    this.publish(inbox);
  }
}

function HostObserver({ hostId, activeId, online, publish, publishActivity }: {
  hostId: string;
  activeId: string | null;
  online: boolean;
  publish(hostId: string, inbox: HostInbox | null): void;
  publishActivity(hostId: string, activity: ReadonlyMap<string, number> | null): void;
}) {
  const [attention] = useState(() => new HostAttention((inbox) => publish(hostId, inbox)));
  const [activity] = useState(() => new HostActivity(hostId));
  useLayoutEffect(() => attention.visit(activeId), [attention, activeId]);
  useEffect(() => () => publish(hostId, null), [hostId, publish]);
  useEffect(() => () => {
    activity.clear();
    publishActivity(hostId, null);
  }, [activity, hostId, publishActivity]);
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
              let activityChanged = false;
              for (const { agent } of page.entries) {
                present.add(agent.id);
                if (live.has(agent.id)) continue;
                changed = attention.observe(agent, true) || changed;
                activityChanged = activity.observe(agent) || activityChanged;
              }
              const cursor = page.pageInfo.nextCursor;
              if (!cursor) {
                for (const id of live) present.add(id);
                changed = attention.prune(present) || changed;
                activityChanged = activity.prune(present) || activityChanged;
              }
              if (changed) attention.emit();
              if (activityChanged) publishActivity(hostId, activity.rollup());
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
          if (update.kind === "upsert" ? activity.observe(update.agent) : activity.remove(id)) {
            publishActivity(hostId, activity.rollup());
          }
        },
      });
      release = () => { unsubscribe(); close(); };
    }).catch(report);
    return () => { disposed = true; release?.(); };
  }, [hostId, online, attention, activity, publishActivity]);
  return null;
}

const InboxContext = createContext<ReadonlyMap<string, HostInbox>>(new Map());
const ActivityContext = createContext<WorkspaceActivity>(new Map());

export function WorkspaceUnreadFeed({ hosts, activeWorkspace, children }: {
  hosts: readonly PluginHostSummary[];
  activeWorkspace: WorkspaceRef | null;
  children: ReactNode;
}) {
  const [byHost, setByHost] = useState<ReadonlyMap<string, HostInbox>>(() => new Map());
  const [activityByHost, setActivityByHost] = useState<WorkspaceActivity>(() => new Map());
  const publish = useCallback((hostId: string, inbox: HostInbox | null) => {
    setByHost((current) => {
      if (!inbox?.size && !current.has(hostId)) return current;
      const next = new Map(current);
      if (inbox?.size) next.set(hostId, inbox);
      else next.delete(hostId);
      return next;
    });
  }, []);
  const publishActivity = useCallback((hostId: string, activity: ReadonlyMap<string, number> | null) => {
    setActivityByHost((current) => {
      const previous = current.get(hostId);
      if (!activity?.size) {
        if (!previous) return current;
        const next = new Map(current);
        next.delete(hostId);
        return next;
      }
      if (previous?.size === activity.size) {
        let same = true;
        for (const [id, timestamp] of activity) {
          if (previous.get(id) === timestamp) continue;
          same = false;
          break;
        }
        if (same) return current;
      }
      return new Map(current).set(hostId, activity);
    });
  }, []);
  return (
    <InboxContext.Provider value={byHost}>
      {hosts.map(({ serverId, status }) => (
        <HostObserver key={serverId} hostId={serverId} online={status === "online"}
          activeId={activeWorkspace?.hostId === serverId ? activeWorkspace.id : null}
          publish={publish} publishActivity={publishActivity} />
      ))}
      <ActivityContext.Provider value={activityByHost}>{children}</ActivityContext.Provider>
    </InboxContext.Provider>
  );
}

export function useWorkspaceUnread(reference: WorkspaceRef): boolean {
  return !!useContext(InboxContext).get(reference.hostId)?.get(reference.id)?.unread;
}

export function useWorkspaceInbox(): ReadonlyMap<string, HostInbox> {
  return useContext(InboxContext);
}

export function useWorkspaceActivity(): WorkspaceActivity {
  return useContext(ActivityContext);
}
