import * as v from "valibot";
import { StableVersionSchema } from "@/schemas/stable-version";
import * as s from "@/schemas/validation";

const candidateId = v.pipe(v.string(), v.regex(/^\d{1,20}$/));

export const downloadUpdateArgs = s.strictObject({
  candidateId,
  review: v.boolean(),
  language: v.picklist(["ja", "en"]),
});

export const UpdateInfoDtoSchema = s.strictObject({
  version: StableVersionSchema,
  body: v.nullable(v.string()),
  channel: v.literal("stable"),
  prerelease: v.literal(false),
  source: v.pipe(v.string(), v.trim(), v.minLength(1)),
  candidate_id: candidateId,
  requires_confirmation: v.boolean(),
  prepared: v.boolean(),
});

const releaseVersion = v.pipe(StableVersionSchema, v.maxLength(128));

export const getReleaseNotesArgs = s.strictObject({ version: releaseVersion });

export const getReleaseHistoryArgs = s.strictObject({
  page: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100)),
});

export const ReleaseHistoryDtoSchema = s.strictObject({
  releases: v.pipe(v.array(s.strictObject({ version: releaseVersion, body: v.nullable(v.string()) })), v.maxLength(5)),
  has_more: v.boolean(),
});

export const ReleaseNotesDtoSchema = s.strictObject({ body: v.nullable(v.string()) });

export const UpdateDownloadProgressEventPayloadSchema = s.looseObject({
  session_id: v.pipe(v.number(), v.integer(), v.gtValue(0)),
  percent: v.nullable(v.pipe(v.number(), v.finite())),
});

export const UpdateReadyEventPayloadSchema = s.looseObject({
  session_id: v.pipe(v.number(), v.integer(), v.gtValue(0)),
});

export type UpdateInfoDto = v.InferOutput<typeof UpdateInfoDtoSchema>;
