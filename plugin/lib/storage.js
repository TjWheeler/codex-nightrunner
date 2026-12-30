import { randomUUID } from 'node:crypto'
import {
  closeSync, constants, fstatSync, linkSync, lstatSync, mkdirSync, openSync,
  readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

// The checkout and the user-selected Codex home are the two trust roots.
// Never create descendants recursively through an unchecked directory.
const stat = path => lstatSync(path, { throwIfNoEntry: false })

function inside(root, path) {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

export function storage(home, projectRoot = process.cwd()) {
  const cwd = realpathSync.native(projectRoot)
  if (!isAbsolute(home) || inside(cwd, resolve(home))) {
    throw new Error('CODEX_HOME must be an absolute directory outside the project')
  }
  home = resolve(home)
  if (!stat(home)) {
    const parent = realpathSync.native(dirname(home))
    if (inside(cwd, parent)) throw new Error('CODEX_HOME must be outside the project')
    mkdirSync(home, { mode: 0o700 })
  }
  if (!stat(home).isDirectory() || inside(cwd, realpathSync.native(home))) {
    throw new Error('Expected an unlinked CODEX_HOME directory outside the project')
  }

  function directory(path, create = false) {
    if (path === cwd || path === home) return true
    if (!inside(cwd, path) && !inside(home, path)) throw new Error('Unexpected storage path')
    if (!directory(dirname(path), create)) return false
    let info = stat(path)
    if (!info && create) {
      try { mkdirSync(path, { mode: 0o700 }) }
      catch (error) { if (error.code !== 'EEXIST') throw error }
      info = stat(path)
    }
    if (!info) return false
    if (!info.isDirectory()) throw new Error('Expected an unlinked directory: ' + path)
    return true
  }

  function inspect(path, create = false) {
    if (!directory(dirname(path), create)) return
    const info = stat(path)
    if (info && (!info.isFile() || info.nlink !== 1)) {
      throw new Error('Expected an unlinked regular file: ' + path)
    }
    return info
  }

  function read(path, retries = 3) {
    const info = inspect(path)
    if (!info) return {}
    let fd
    try {
      fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      const opened = fstatSync(fd)
      if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== info.dev || opened.ino !== info.ino) {
        // A worker may atomically publish a new snapshot during a status read.
        // Recheck the entire path and descriptor before reading any bytes.
        if (retries && opened.isFile() && opened.nlink <= 1) return read(path, retries - 1)
        throw new Error('File changed during open')
      }
      const value = JSON.parse(readFileSync(fd, 'utf8').replace(/^\uFEFF/, ''))
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object')
      return value
    } catch (error) {
      if (error.code === 'ENOENT' && retries) return read(path, retries - 1)
      throw new Error(path + ': ' + error.message)
    } finally {
      if (fd !== undefined) closeSync(fd)
    }
  }

  function write(path, value, exclusive = false) {
    inspect(path, true)
    const tmp = path + '.' + randomUUID()
    const fd = openSync(tmp, 'wx', 0o600)
    let remove = true
    try {
      try { writeFileSync(fd, JSON.stringify(value, null, 2) + '\n') }
      finally { closeSync(fd) }
      inspect(path)
      if (exclusive) linkSync(tmp, path)
      else {
        renameSync(tmp, path)
        remove = false
      }
    } finally {
      if (remove && directory(dirname(tmp))) unlinkSync(tmp)
    }
  }

  return { read, write, directory, project: join(cwd, '.codex/nightrunner.json'), home }
}
