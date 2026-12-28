import { openDB } from 'idb'
import type { Project, UserFont } from './types.ts'
import { normalize } from './model.ts'

const db = openDB('inso-maker', 1, {
  upgrade(d) {
    d.createObjectStore('projects', { keyPath: 'id' })
    d.createObjectStore('fonts', { keyPath: 'id' })
  },
})
const LAST = 'inso-maker:last'

export async function saveProject(p: Project) {
  await (await db).put('projects', p)
  localStorage.setItem(LAST, p.id)
}
export const setLast = (id: string) => localStorage.setItem(LAST, id)
export async function getProject(id: string) {
  const p = await (await db).get('projects', id)
  return p ? normalize(p) : null
}
export async function listProjects(): Promise<Project[]> {
  const all: Project[] = await (await db).getAll('projects')
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}
export async function lastProject() {
  const id = localStorage.getItem(LAST)
  return (id && (await getProject(id))) || (await listProjects()).map(normalize)[0] || null
}
export const deleteProject = async (id: string) => (await db).delete('projects', id)
export const listFonts = async (): Promise<UserFont[]> => (await db).getAll('fonts')
export const saveFont = async (f: UserFont) => (await db).put('fonts', f)
export const deleteFont = async (id: string) => (await db).delete('fonts', id)
