// Klein gehalten, damit der MCP-Server die Zeichen-Bausteine erst lädt, wenn eine KI wirklich ein Bild macht.
export const FORMATE = { hochkant: [1080, 1350], quadrat: [1080, 1080], story: [1080, 1920] } as const;
export const SCHRIFTEN = ["Mona Sans", "Fraunces", "Nunito", "Anton"];
export interface Ergebnis { id?: string; breite: number; hoehe: number; klein: string; hinweise: string[] }
