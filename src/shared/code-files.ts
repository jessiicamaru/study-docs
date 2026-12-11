// Code and data files shown read-only with their colours (highlight.js): the extension and the
// highlight.js language for it. Listed in the sidebar only when "Hiện file code" is on.

export const CODE_LANGUAGES: Record<string, string> = {
  '.json': 'json',
  '.jsonc': 'json',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.py': 'python',
  '.java': 'java',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.hpp': 'cpp',
  '.cs': 'csharp',
  '.go': 'go',
  '.rs': 'rust',
  '.rb': 'ruby',
  '.php': 'php',
  '.swift': 'swift',
  '.lua': 'lua',
  '.r': 'r',
  '.sql': 'sql',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.xml': 'xml',
  '.toml': 'ini',
  '.ini': 'ini',
  '.cfg': 'ini',
  '.env': 'bash',
  '.sh': 'bash',
  '.bash': 'bash',
  '.ps1': 'powershell',
  '.bat': 'dos',
  '.cmd': 'dos',
  '.css': 'css',
  '.scss': 'scss',
  '.less': 'less',
  '.graphql': 'graphql',
  '.dockerfile': 'dockerfile'
}

/** ".py" for "a/b/x.py" (lower case). */
export const extOf = (file: string): string => {
  const name = file.split(/[\\/]/).pop() ?? file
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}
