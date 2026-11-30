import type { CommandArgsSchemaRegistry, SettingsProfile } from "@/api/schemas";
import type { SchemaOutput } from "@/schemas/parse";

export type MockCommandWithArgs = keyof CommandArgsSchemaRegistry;
export type ParsedBrowserMockArgs<TCommand extends MockCommandWithArgs> = SchemaOutput<
  CommandArgsSchemaRegistry[TCommand]
>;
export type DevSettingsProfile = SettingsProfile;
