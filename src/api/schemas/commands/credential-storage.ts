import * as s from "@/schemas/validation";
import { CredentialStorageKindSchema } from "../platform-info";

export const setCredentialStorageArgs = s.object({
  storage: CredentialStorageKindSchema,
});
