import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { type PluginSidebarViewProps, type WorkspaceRef, useWorkspace, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type DensityMetrics, LIST_INSET } from "../shared/display-settings";
import { useT } from "./i18n";
import { StatusIndicator } from "./status-indicator";
import { useUnreadWorkspaces } from "./workspace-unread";

type Props = Pick<PluginSidebarViewProps, "theme" | "navigation"> & {
  activeKey: string | null;
  where?: (workspace: PluginWorkspaceSnapshot) => boolean;
  metrics: DensityMetrics;
};

const byIndicator = (workspace: PluginWorkspaceSnapshot) => workspace.indicator;

function ActivityShortcut({ reference, active, unread, navigation, theme, metrics }:
  Pick<Props, "navigation" | "theme" | "metrics"> & { reference: WorkspaceRef; active: boolean; unread: boolean }) {
  const t = useT();
  const row = useWorkspace(reference, ({ title, name, projectDisplayName, kind, indicator }) => ({
    title: title ?? name, projectDisplayName, kind, indicator,
  }));
  if (!row) return null;
  const name = row.projectDisplayName ? `${row.title} · ${row.projectDisplayName}` : row.title;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }}
      accessibilityLabel={t(unread ? "a11y.unreadWorkspace" : "a11y.openWorkspace", { name })}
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
    </Pressable>
  );
}

export function ActivityPeek({ activeKey, where, navigation, theme, metrics }: Props) {
  const t = useT();
  const unreadByHost = useUnreadWorkspaces();
  const [expanded, setExpanded] = useState(false);
  const eligible = useCallback((workspace: PluginWorkspaceSnapshot) =>
    workspace.archivingAt === null && (workspace.indicator === "running" ||
      (workspace.ref.key !== activeKey && unreadByHost.get(workspace.hostId)?.has(workspace.id) === true)) &&
    (!where || where(workspace)), [activeKey, unreadByHost, where]);
  const groups = useWorkspaces({ where: eligible, groupBy: byIndicator });
  const activity = useMemo(() => {
    const unread: WorkspaceRef[] = [];
    const running: WorkspaceRef[] = [];
    let runningCount = 0;
    for (const group of groups) {
      const isRunning = group.key === "running";
      if (isRunning) runningCount += group.items.length;
      for (const ref of group.items) {
        if (ref.key !== activeKey && unreadByHost.get(ref.hostId)?.has(ref.id)) unread.push(ref);
        else if (isRunning) running.push(ref);
      }
    }
    return { unread, running, runningCount };
  }, [groups, unreadByHost, activeKey]);
  if (!activity.unread.length && !activity.runningCount) return null;
  const font = { fontSize: metrics.secondaryFontSize, lineHeight: metrics.secondaryLineHeight };
  const counts = `${t("activity.unread", { count: activity.unread.length })} · ${t("activity.running", { count: activity.runningCount })}`;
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
      {expanded ? [activity.unread, activity.running].flatMap((refs, group) => refs.map((reference) => (
        <ActivityShortcut key={reference.key} reference={reference} active={reference.key === activeKey}
          unread={group === 0} navigation={navigation} theme={theme} metrics={metrics} />
      ))) : null}
    </View>
  );
}
