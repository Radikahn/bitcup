/** Quotes a value for Bitbucket's `q=` filter language. Always use this for user input. */
export function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Joins the filters that apply: and(text && `name ~ ${quote(text)}`, mine && '...') */
export function and(...clauses: (string | false | null | undefined)[]): string | undefined {
  const used = clauses.filter((c): c is string => !!c);
  return used.length ? used.join(' AND ') : undefined;
}
