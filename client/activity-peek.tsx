import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { type PluginSidebarViewProps, type WorkspaceRef, useWorkspace, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type DensityMetrics, LIST_INSET } from "../shared/display-settings";
import { useT } from "./i18n";
import { formatRelativeTime, useMinuteNow } from "./snapshot-fields";
import { sidebarIndicator, StatusIndicator } from "./status-indicator";
import { type InboxEntry, useWorkspaceInbox, useWorkspaceActivity } from "./workspace-unread";

type Props = Pick<PluginSidebarViewProps, "theme" | "navigation"> & {
  activeKey: string | null;
  where?: (workspace: PluginWorkspaceSnapshot) => boolean;
  showBackground: boolean;
  focusSince: number | null;
  showLastActivity: boolean;
  metrics: DensityMetrics;
};

const NO_WORKSPACES: readonly WorkspaceRef[] = [];

function reconcileQueue(previous: readonly WorkspaceRef[], eligible: readonly WorkspaceRef[]) {
  const remaining = new Map(eligible.map((reference) => [reference.key, reference]));
  const queue: WorkspaceRef[] = [];
  for (const reference of previous) {
    const current = remaining.get(reference.key);
    if (current) {
      queue.push(current);
      remaining.delete(reference.key);
    }
  }
  // The query sorts arrivals by activity, but never moves members already in the queue.
  for (const reference of remaining.values()) queue.push(reference);
  return queue;
}

function ActivityShortcut({ reference, active, entry, inbox = false, navigation, theme, metrics, activityTime, now }:
  Pick<Props, "navigation" | "theme" | "metrics"> & {
    reference: WorkspaceRef;
    active: boolean;
    entry?: InboxEntry;
    inbox?: boolean;
    activityTime(workspace: PluginWorkspaceSnapshot): number;
    now: number | null;
  }) {
  const t = useT();
  const row = useWorkspace(reference, (workspace) => ({
    title: workspace.title ?? workspace.name,
    projectDisplayName: workspace.projectDisplayName,
    kind: workspace.kind,
    indicator: workspace.indicator,
    timestamp: now === null ? null : inbox
      ? entry?.pending?.at ?? (workspace.indicator === "needs_input" ? Date.parse(workspace.statusEnteredAt ?? "") : entry?.unread?.at)
      : activityTime(workspace),
  }));
  if (!row) return null;
  const name = row.projectDisplayName ? `${row.title} · ${row.projectDisplayName}` : row.title;
  const age = now !== null && typeof row.timestamp === "number" && Number.isFinite(row.timestamp)
    ? formatRelativeTime(row.timestamp, now, t) : null;
  const reason = inbox ? entry?.pending?.reason ?? (row.indicator === "needs_input" ? "input" : entry?.unread?.reason) : null;
  const reasonText = reason ? t(`activity.${reason}`) : null;
  const unread = !!entry?.unread && !active;
  const label = t(unread ? "a11y.unreadWorkspace" : "a11y.openWorkspace", { name });
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }}
      accessibilityLabel={[label, reasonText, age].filter(Boolean).join(", ")}
      onPress={() => navigation.openWorkspace(reference)}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6,
        paddingStart: LIST_INSET + 14, paddingEnd: 12, minHeight: metrics.rowMinHeight,
        backgroundColor: active || pressed ? theme.colors.surface2 : undefined })}>
      <StatusIndicator indicator={row.indicator} kind={row.kind} theme={theme} height={metrics.primaryLineHeight} />
      <View style={{ flex: 1, minWidth: 0, paddingVertical: reasonText ? 3 : 0 }}>
        <Text numberOfLines={1} style={{ color: theme.colors.foreground,
          fontSize: metrics.primaryFontSize, lineHeight: metrics.primaryLineHeight }}>
          {row.title}
          {!reasonText && row.projectDisplayName ? <Text style={{ color: theme.colors.foregroundMuted }}> · {row.projectDisplayName}</Text> : null}
        </Text>
        {reasonText ? <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted,
          fontSize: metrics.secondaryFontSize, lineHeight: metrics.secondaryLineHeight }}>
          {reasonText}{row.projectDisplayName ? ` · ${row.projectDisplayName}` : ""}
        </Text> : null}
      </View>
      {unread ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.colors.accent }} /> : null}
      {age ? (
        <Text numberOfLines={1} style={{ flexShrink: 0, color: theme.colors.foregroundMuted,
          fontSize: metrics.secondaryFontSize, lineHeight: metrics.primaryLineHeight }}>{age}</Text>
      ) : null}
    </Pressable>
  );
}

export function ActivityPeek({ activeKey, where, focusSince, showBackground, showLastActivity, navigation, theme, metrics }: Props) {
  const t = useT();
  const inboxByHost = useWorkspaceInbox();
  const activityByHost = useWorkspaceActivity();
  const activityTime = useCallback((workspace: PluginWorkspaceSnapshot) => {
    const agent = activityByHost.get(workspace.hostId)?.get(workspace.id) ?? -Infinity;
    const prompt = workspace.lastPromptAt == null ? NaN : Date.parse(workspace.lastPromptAt);
    return Math.max(agent, Number.isFinite(prompt) ? prompt : -Infinity);
  }, [activityByHost]);
  const oldestFirst = useCallback((a: PluginWorkspaceSnapshot, b: PluginWorkspaceSnapshot) => {
    const left = activityTime(a);
    const right = activityTime(b);
    if (left === right) return a.ref.key.localeCompare(b.ref.key);
    if (left === -Infinity) return 1;
    if (right === -Infinity) return -1;
    return left - right;
  }, [activityTime]);
  const classify = useCallback((workspace: PluginWorkspaceSnapshot) => {
    if (workspace.archivingAt !== null || (!showBackground && workspace.background)) return null;
    const entry = inboxByHost.get(workspace.hostId)?.get(workspace.id);
    if (entry?.pending || workspace.indicator === "needs_input") return "needs";
    if (workspace.ref.key !== activeKey && entry?.unread) return "unread";
    return sidebarIndicator(workspace.indicator) === "running" && (!where || where(workspace))
      && (focusSince === null || workspace.pinnedAt != null || activityTime(workspace) >= focusSince) ? "running" : null;
  }, [inboxByHost, showBackground, activeKey, where, focusSince, activityTime]);
  const eligible = useCallback((workspace: PluginWorkspaceSnapshot) => classify(workspace) !== null, [classify]);
  const groupBy = useCallback((workspace: PluginWorkspaceSnapshot) => classify(workspace) ?? [], [classify]);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [runningOpen, setRunningOpen] = useState(false);
  const now = useMinuteNow((inboxOpen || runningOpen) && showLastActivity);
  const groups = useWorkspaces({ where: eligible, orderBy: oldestFirst, groupBy });
  const needs = groups.find(({ key }) => key === "needs")?.items ?? NO_WORKSPACES;
  const unread = groups.find(({ key }) => key === "unread")?.items ?? NO_WORKSPACES;
  const candidates = groups.find(({ key }) => key === "running")?.items ?? NO_WORKSPACES;
  const [queueState, setQueueState] = useState(() => ({
    candidates, queue: reconcileQueue(NO_WORKSPACES, candidates),
  }));
  let queue = queueState.queue;
  if (queueState.candidates !== candidates) {
    queue = reconcileQueue(queue, candidates);
    setQueueState({ candidates, queue });
  }
  const render = (reference: WorkspaceRef, inbox: boolean) => (
    <ActivityShortcut key={reference.key} reference={reference} active={reference.key === activeKey}
      entry={inboxByHost.get(reference.hostId)?.get(reference.id)} inbox={inbox}
      navigation={navigation} theme={theme} metrics={metrics} activityTime={activityTime}
      now={showLastActivity ? now : null} />
  );
  return <>
    {needs.length || unread.length ? (
      <ActivitySection title={t("activity.inbox")} expanded={inboxOpen} onToggle={() => setInboxOpen(!inboxOpen)}
        counts={[needs.length ? t("activity.needsCount", { count: needs.length }) : null,
          unread.length ? t("activity.unread", { count: unread.length }) : null].filter(Boolean).join(" · ")}
        theme={theme} metrics={metrics}>
        {inboxOpen && needs.map((reference) => render(reference, true))}
        {inboxOpen && unread.map((reference) => render(reference, true))}
      </ActivitySection>
    ) : null}
    {queue.length ? (
      <ActivitySection title={t("activity.title")} counts={t("activity.running", { count: queue.length })}
        expanded={runningOpen} onToggle={() => setRunningOpen(!runningOpen)} theme={theme} metrics={metrics}>
        {runningOpen && queue.map((reference) => render(reference, false))}
      </ActivitySection>
    ) : null}
  </>;
}

function ActivitySection({ title, counts, expanded, onToggle, children, theme, metrics }: {
  title: string; counts: string; expanded: boolean; onToggle(): void; children: ReactNode;
  theme: Props["theme"]; metrics: DensityMetrics;
}) {
  const font = { fontSize: metrics.secondaryFontSize, lineHeight: metrics.secondaryLineHeight };
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={onToggle}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap",
          minHeight: 32, paddingStart: LIST_INSET, paddingEnd: 12,
          backgroundColor: pressed ? theme.colors.surface2 : undefined })}>
        <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={metrics.secondaryFontSize} color={theme.colors.foregroundMuted} />
        <Text style={{ ...font, color: theme.colors.foreground, fontWeight: "600" }}>{title}</Text>
        <Text style={{ ...font, color: theme.colors.foregroundMuted }}>{counts}</Text>
      </Pressable>
      {children}
    </View>
  );
}
