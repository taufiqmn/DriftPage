/* Whiteboard — boards are saved in this browser (IndexedDB), separately from
   documents, so nothing here can disturb the writing side of the app. */
const NAME = 'driftpage-whiteboard';
let dbp;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('boards', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function run(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('boards', mode), req = fn(t.objectStore('boards'));
    t.oncomplete = () => res(req.result); t.onerror = t.onabort = () => rej(t.error);
  });
}
export const listBoards = async () => (await run('readonly', s => s.getAll())).sort((a, b) => b.updatedAt - a.updatedAt);
export const saveBoard = (b) => run('readwrite', s => s.put(b));
export const deleteBoard = (id) => run('readwrite', s => s.delete(id));
export const blankBoard = (name = 'Untitled board') => ({
  id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  name, objects: [], cam: { x: 0, y: 0, z: 1 }, grid: 'dots', updatedAt: Date.now(),
});
