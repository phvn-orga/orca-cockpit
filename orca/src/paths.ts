// The files' paths as both the panel and the worker read them. Pure: the panel has no Node.

/** Whether a file is read formatted, in Orca's editor. */
export const isMarkdown = (path: string): boolean => /\.(md|markdown)$/i.test(path)

/** The whole path of a place's file. */
export const wholePath = (place: string, file: string): string => `${place.replace(/[/\\]+$/, '')}/${file}`
