/**
 * Email-küldő port (KG-85). Az adapter: `adapters/resend/client.ts`. A címzett, a tárgy és a tartalom személyes
 * adat: az adapter sem logolja, és hibaüzenetbe sem teszi.
 */
export type OutgoingEmail = {
  /** `Név <cím>` alakban. */
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  html: string;
  text: string;
  /** Személyes adat nélküli címkék (brand, email-típus) a későbbi kézbesítési eseményekhez. */
  tags: { name: string; value: string }[];
};

export type EmailSenderPort = {
  /**
   * Egy email elküldése. Az `idempotencyKey` a szolgáltatónál is dedupál: ugyanazzal a kulccsal és tartalommal
   * ismételt kérés nem küld újra, hanem az eredeti azonosítót adja vissza.
   */
  send(email: OutgoingEmail, options: { idempotencyKey: string }): Promise<{ id: string }>;
};
