import type { PluginServerContext } from "@getpaseo/plugin/server";
import { displaySettings } from "./shared/display-settings";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(displaySettings);
  return () => {};
}
