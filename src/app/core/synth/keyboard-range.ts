/** Clavier 4 octaves : C2 (36) à C6 (84), commun aux rendus 2D et 3D. */
export const FIRST_NOTE = 36;
export const LAST_NOTE = 84;

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export const isBlackKey = (note: number) => BLACK_PITCH_CLASSES.has(note % 12);
