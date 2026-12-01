/** Directory trees drawn with box characters, including nested branches. */
export const isTree = (text: string): boolean => /^[ \t│]*[├└]─/m.test(text)
