export type AccentParts = { before: string; accent: string; after: string };

/**
 * A címet a kiemelt rész körül három darabra vágja. Ha nincs kiemelés, vagy nem szerepel a címben,
 * `null`, és a cím egyszínű marad.
 */
export function splitAccent(title: string, accent: string | undefined): AccentParts | null {
  if (!accent) return null;
  const index = title.indexOf(accent);
  if (index === -1) return null;
  return {
    before: title.slice(0, index),
    accent,
    after: title.slice(index + accent.length),
  };
}
