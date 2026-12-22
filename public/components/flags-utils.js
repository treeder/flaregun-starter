const FORBIDDEN_FLAG_NAMES = new Set(['__proto__', 'constructor', 'prototype'])

export function isForbiddenFlagName(name) {
  return FORBIDDEN_FLAG_NAMES.has(name)
}

export function parseSetFlagParams(search) {
  const params = new URLSearchParams(search)
  const seen = new Set()
  for (const raw of params.getAll('setFlag')) {
    for (const part of raw.split(',')) {
      const flag = part.trim()
      if (flag && !FORBIDDEN_FLAG_NAMES.has(flag)) {
        seen.add(flag)
      }
    }
  }
  return [...seen]
}
