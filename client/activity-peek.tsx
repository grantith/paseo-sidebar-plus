import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { type PluginSidebarViewProps, type WorkspaceRef, useWorkspace, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type DensityMetrics, LIST_INSET } from "../shared/display-settings";
import { useT } from "./i18n";
import { formatRelativeTime, useMinuteNow } from "./snapshot-fields";
import { StatusIndicator } from "./status-indicator";
import { useUnreadWorkspaces, useWorkspaceActivity } from "./workspace-unread";

type Props = Pick<PluginSidebarViewProps, "theme" | "navigation"> & {
  activeKey: string | null;
  where?: (workspace: PluginWorkspaceSnapshot) => boolean;
  focusSince: number | null;
  showLastActivity: boolean;
  metrics: DensityMetrics;
};

const groupActivity = (workspace: PluginWorkspaceSnapshot) =>
  workspace.indicator === "running" ? ["all", "running"] : "all";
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

function ActivityShortcut({ reference, active, unread, navigation, theme, metrics, activityTime, now }:
  Pick<Props, "navigation" | "theme" | "metrics"> & {
    reference: WorkspaceRef;
    active: boolean;
    unread: boolean;
    activityTime(workspace: PluginWorkspaceSnapshot): number;
    now: number | null;
  }) {
  const t = useT();
  const row = useWorkspace(reference, (workspace) => ({
    title: workspace.title ?? workspace.name,
    projectDisplayName: workspace.projectDisplayName,
    kind: workspace.kind,
    indicator: workspace.indicator,
    timestamp: now === null ? null : activityTime(workspace),
  }));
  if (!row) return null;
  const name = row.projectDisplayName ? `${row.title} · ${row.projectDisplayName}` : row.title;
  const age = now !== null && row.timestamp !== null ? formatRelativeTime(row.timestamp, now, t) : null;
  const label = t(unread ? "a11y.unreadWorkspace" : "a11y.openWorkspace", { name });
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }}
      accessibilityLabel={age ? `${label}, ${age}` : label}
      onPress={() => navigation.openWorkspace(reference)}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6,
        paddingStart: LIST_INSET + 14, paddingEnd: 12, minHeight: metrics.rowMinHeight,
        backgroundColor: active || pressed ? theme.colors.surface2 : undefined })}>
      <StatusIndicator indicator={row.indicator} kind={row.kind} theme={theme} height={metrics.primaryLineHeight} />
      <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: theme.colors.foreground,
        fontSize: metrics.primaryFontSize, lineHeight: metrics.primaryLineHeight }}>
        {row.title}
        {row.projectDisplayName ? <Text style={{ color: theme.colors.foregroundMuted }}> · {row.projectDisplayName}</Text> : null}
      </Text>
      {unread ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.colors.accent }} /> : null}
      {age ? (
        <Text numberOfLines={1} style={{ flexShrink: 0, color: theme.colors.foregroundMuted,
          fontSize: metrics.secondaryFontSize, lineHeight: metrics.primaryLineHeight }}>{age}</Text>
      ) : null}
    </Pressable>
  );
}

export function ActivityPeek({ activeKey, where, focusSince, showLastActivity, navigation, theme, metrics }: Props) {
  const t = useT();
  const unreadByHost = useUnreadWorkspaces();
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
  const [expanded, setExpanded] = useState(false);
  const now = useMinuteNow(expanded && showLastActivity);
  const eligible = useCallback((workspace: PluginWorkspaceSnapshot) =>
    workspace.archivingAt === null && (workspace.indicator === "running" ||
      (workspace.ref.key !== activeKey && unreadByHost.get(workspace.hostId)?.has(workspace.id) === true)) &&
    (!where || where(workspace)) &&
    (focusSince === null || workspace.pinnedAt != null || activityTime(workspace) >= focusSince),
  [activeKey, unreadByHost, where, focusSince, activityTime]);
  const groups = useWorkspaces({ where: eligible, orderBy: oldestFirst, groupBy: groupActivity });
  const candidates = groups.find(({ key }) => key === "all")?.items ?? NO_WORKSPACES;
  const [queueState, setQueueState] = useState(() => ({
    candidates, queue: reconcileQueue(NO_WORKSPACES, candidates),
  }));
  let queue = queueState.queue;
  if (queueState.candidates !== candidates) {
    queue = reconcileQueue(queue, candidates);
    setQueueState({ candidates, queue });
  }
  const unread = useMemo(() => {
    const keys = new Set<string>();
    for (const reference of queue) {
      if (reference.key !== activeKey && unreadByHost.get(reference.hostId)?.has(reference.id)) {
        keys.add(reference.key);
      }
    }
    return keys;
  }, [queue, unreadByHost, activeKey]);
  if (!queue.length) return null;
  const runningCount = groups.find(({ key }) => key === "running")?.items.length ?? 0;
  const font = { fontSize: metrics.secondaryFontSize, lineHeight: metrics.secondaryLineHeight };
  const counts = `${t("activity.unread", { count: unread.size })} · ${t("activity.running", { count: runningCount })}`;
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap",
          minHeight: 32, paddingStart: LIST_INSET, paddingEnd: 12,
          backgroundColor: pressed ? theme.colors.surface2 : undefined })}>
        <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={metrics.secondaryFontSize} color={theme.colors.foregroundMuted} />
        <Text style={{ ...font, color: theme.colors.foreground, fontWeight: "600" }}>{t("activity.title")}</Text>
        <Text style={{ ...font, color: theme.colors.foregroundMuted }}>{counts}</Text>
      </Pressable>
      {expanded ? queue.map((reference) => (
        <ActivityShortcut key={reference.key} reference={reference} active={reference.key === activeKey}
          unread={unread.has(reference.key)} navigation={navigation} theme={theme} metrics={metrics}
          activityTime={activityTime} now={showLastActivity ? now : null} />
      )) : null}
    </View>
  );
}
