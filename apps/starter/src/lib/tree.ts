/** 미리보기 파일 목록(`/` 구분 경로)을 화면용 트리로 바꾼다. 폴더 먼저, 같은 종류끼리는 코드 단위 순서. */

export interface FileEntry {
  path: string;
  size: number;
}

export interface TreeFolder {
  kind: 'folder';
  name: string;
  path: string;
  children: TreeNode[];
}

export interface TreeFile {
  kind: 'file';
  name: string;
  path: string;
  size: number;
}

export type TreeNode = TreeFolder | TreeFile;

const byName = (a: TreeNode, b: TreeNode) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function sortTree(nodes: TreeNode[]): TreeNode[] {
  const folders = nodes.filter((n): n is TreeFolder => n.kind === 'folder').sort(byName);
  const files = nodes.filter((n): n is TreeFile => n.kind === 'file').sort(byName);
  for (const f of folders) f.children = sortTree(f.children);
  return [...folders, ...files];
}

export function buildTree(files: readonly FileEntry[]): TreeNode[] {
  const root: TreeNode[] = [];
  const folders = new Map<string, TreeFolder>();
  for (const file of files) {
    const parts = file.path.split('/');
    let level = root;
    let prefix = '';
    for (let i = 0; i < parts.length - 1; i++) {
      prefix = prefix ? `${prefix}/${parts[i]}` : (parts[i] as string);
      let folder = folders.get(prefix);
      if (!folder) {
        folder = { kind: 'folder', name: parts[i] as string, path: prefix, children: [] };
        folders.set(prefix, folder);
        level.push(folder);
      }
      level = folder.children;
    }
    level.push({ kind: 'file', name: parts[parts.length - 1] as string, path: file.path, size: file.size });
  }
  return sortTree(root);
}

/** 바이트 수를 사람이 읽기 쉬운 문자열로 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
}
