export const interactionModes = ['browse_only', 'select', 'vote'] as const;
export const fieldTypes = ['short_text', 'long_text', 'number', 'boolean', 'single_choice', 'multiple_choice'] as const;

export type InteractionMode = typeof interactionModes[number];
export type FieldType = typeof fieldTypes[number];
export type LocalizedText = { pl: string; en?: string | null };
export type ChoiceOption = { key: string; labelPl: string; labelEn?: string | null; descriptionPl?: string | null; descriptionEn?: string | null };
