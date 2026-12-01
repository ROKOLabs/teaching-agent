// The git branches a Claude Code transcript was on. Each entry carries `gitBranch` (an undocumented
// field, like the rest of the format), and a session can change branch partway, so every line
// counts. Transcripts reach tens of MB: the file is read in chunks and the scan stops early.
import fs from 'node:fs';
import { StringDecoder } from 'node:string_decoder';

const GIT_BRANCH = /"gitBranch":"((?:[^"\\]|\\.)*)"/;
const CHUNK_BYTES = 1024 * 1024;

/** The branch of one transcript line, or null when it has none. */
export function branchOfLine(line: string): string | null {
  const match = GIT_BRANCH.exec(line);
  if (!match) return null;
  try {
    const branch = JSON.parse(`"${match[1]}"`) as string;
    return branch === '' ? null : branch;
  } catch {
    return null;
  }
}

/**
 * The distinct branches of a transcript file, in order of first use. Stops at the first branch
 * for which `stop` is true. Null when the file cannot be read.
 */
export function transcriptBranches(file: string, stop: (branch: string) => boolean = () => false): string[] | null {
  let fd: number;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return null;
  }
  const branches: string[] = [];
  const decoder = new StringDecoder('utf8');
  const buffer = Buffer.alloc(CHUNK_BYTES);
  let carry = '';
  const take = (line: string): boolean => {
    const branch = branchOfLine(line);
    if (branch === null) return false;
    if (!branches.includes(branch)) branches.push(branch);
    return stop(branch);
  };
  try {
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, CHUNK_BYTES, null);
      if (read === 0) break;
      const lines = (carry + decoder.write(buffer.subarray(0, read))).split('\n');
      carry = lines.pop() ?? '';
      for (const line of lines) if (take(line)) return branches;
    }
    take(carry + decoder.end());
    return branches;
  } catch {
    return branches.length > 0 ? branches : null;
  } finally {
    fs.closeSync(fd);
  }
}
