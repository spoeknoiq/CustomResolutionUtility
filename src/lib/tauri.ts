export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function currentWindow() {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow();
}

export async function startDraggingWindow(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    await (await currentWindow()).startDragging();
    return true;
  } catch {
    return false;
  }
}

export async function minimizeWindow(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    await (await currentWindow()).minimize();
    return true;
  } catch {
    return false;
  }
}

export async function toggleMaximizeWindow(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    await (await currentWindow()).toggleMaximize();
    return true;
  } catch {
    return false;
  }
}

export async function closeWindow(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    await (await currentWindow()).close();
    return true;
  } catch {
    return false;
  }
}
