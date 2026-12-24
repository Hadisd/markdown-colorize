/** Front matter: YAML between two --- lines at the very top of the file. Group 1 is the YAML. */
export const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/
