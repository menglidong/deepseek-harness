/** Stage the packager skill (SKILL.md + CLI scripts) for distribution or installer embedding. */
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function skillVersion() {
  const pkg = JSON.parse(readFileSync(join(SKILL_ROOT, 'package.json'), 'utf8'))
  return pkg.version || '0.0.0'
}

/**
 * Copy the skill into `targetDir/dsh-packager/` (layout: SKILL.md, scripts/dsh-packager/...).
 * Never copies keys, tests, node_modules or build output.
 */
export function stageSkill(targetDir) {
  const skillDir = join(targetDir, 'dsh-packager')
  mkdirSync(skillDir, { recursive: true })
  cpSync(join(SKILL_ROOT, 'SKILL.md'), join(skillDir, 'SKILL.md'))
  const scriptsRoot = join(skillDir, 'scripts', 'dsh-packager')
  for (const part of ['bin', 'src', 'registry']) {
    cpSync(join(SKILL_ROOT, part), join(scriptsRoot, part), { recursive: true })
  }
  cpSync(join(SKILL_ROOT, 'package.json'), join(scriptsRoot, 'package.json'))
  return skillDir
}

/** Pack the staged skill into a .tgz archive. */
export function packSkillTgz(outFile) {
  const temp = mkdtempSync(join(tmpdir(), 'dsh-packager-skill-'))
  try {
    stageSkill(temp)
    const archiveName = 'dsh-packager-skill.tgz'
    // Windows bsdtar treats `G:` in -f as a remote host, so archive inside the temp cwd first.
    const tar = spawnSync('tar', ['-czf', archiveName, 'dsh-packager'], { cwd: temp, encoding: 'utf8' })
    if (tar.status !== 0) {
      throw new Error(`tar 打包失败: ${tar.error?.message || tar.stderr || tar.stdout}`)
    }
    const built = join(temp, archiveName)
    if (!existsSync(built)) throw new Error(`tar 未生成产物: ${built}`)
    const target = resolve(outFile)
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(built, target)
    return { outFile: target, staged: join(temp, 'dsh-packager') }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

/** Read staged skill files as a map of relative path -> content (for verification/tests). */
export function listStagedSkillFiles(skillDir) {
  const out = []
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(join(dir, entry.name), rel)
      else out.push(rel)
    }
  }
  walk(skillDir, '')
  return out.sort()
}
