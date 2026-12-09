export function needsForeignKeysOff(sql: string): boolean {
  return sql.includes('-- foreign-keys-off-rebuild');
}
