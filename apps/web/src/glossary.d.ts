/**
 * Plain-language meanings for the words this app uses. One idea per entry, short sentences, an example where it helps.
 * The same words are used on every screen. These are DRAFT wording until a non-engineer has read them (H3 review) and until
 * they are translated and reviewed by native speakers (H2).
 */
export interface GlossaryEntry {
    term: string;
    short: string;
    example?: string;
}
export declare const GLOSSARY: Record<string, GlossaryEntry>;
