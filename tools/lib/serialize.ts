// One way to write sample projects to disk, so regenerating a sample gives a small, stable diff:
// short values (points, small objects) stay on one line, everything else is indented.

const MAX_INLINE = 110

function write(value: unknown, indent: string): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  const compact = JSON.stringify(value)
  if (compact.length <= MAX_INLINE) return compact
  const inner = indent + ' '
  if (Array.isArray(value)) return `[\n${value.map(v => inner + write(v, inner)).join(',\n')}\n${indent}]`
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined)
  return `{\n${entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${write(v, inner)}`).join(',\n')}\n${indent}}`
}

/** The exact text of a sample file. JSON.parse of it gives back the project. */
export function serializeProject(project: unknown): string {
  return write(project, '') + '\n'
}
