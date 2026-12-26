/** A szikra-robbanás eseménye: a lebegő tárgyak küldik kattintáskor, az `Embers` canvas rajzolja ki. */
export const SPARKS_EVENT = "kg:sparks";

export type SparkTone = "ruby" | "sapphire";

export type SparksDetail = { x: number; y: number; tone: SparkTone };

export function emitSparks(detail: SparksDetail) {
  window.dispatchEvent(new CustomEvent<SparksDetail>(SPARKS_EVENT, { detail }));
}
