import { useComposer } from "@getpaseo/plugin/client";
import { Toggle } from "@getpaseo/plugin/client/ui";
import { READ_LATER_METADATA_KEY } from "../shared/permissions";

export function isMarkedReadLater(
  metadata: Readonly<Record<string, unknown>> | null | undefined,
): boolean {
  const raw = metadata?.[READ_LATER_METADATA_KEY];
  return raw === true || (typeof raw === "string" && raw.length > 0);
}

export function readLaterTimestamp(
  metadata: Readonly<Record<string, unknown>> | null | undefined,
): string | null {
  const raw = metadata?.[READ_LATER_METADATA_KEY];
  if (typeof raw === "string" && raw.length > 0) return raw;
  return null;
}

export function ReadLaterComposerToggle() {
  const composer = useComposer();
  if (composer.context !== "agent") return null;

  const marked = isMarkedReadLater(composer.agent.metadata);
  return (
    <Toggle
      title="Read later"
      icon="Bookmark"
      value={marked}
      onValueChange={({ value }) =>
        composer.setMetadata({
          [READ_LATER_METADATA_KEY]: value ? new Date().toISOString() : null,
        })
      }
    />
  );
}
