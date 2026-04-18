import { exec } from 'node:child_process';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

import { persistentConfig } from '../config-storage/persist';
import { getWorkspacesBasePath } from '../../helper/workspace/meta';
import type { NamespaceHandlers } from '../type';

async function runGitCommand(
  command: string,
  cwd: string
): Promise<{ success: boolean; output: string; error: string }> {
  return new Promise(resolve => {
    exec(
      command,
      { cwd, maxBuffer: 10 * 1024 * 1024, timeout: 60000 },
      (error, stdout, stderr) => {
        resolve({
          success: !error,
          output: stdout,
          error: stderr || (error ? error.message : ''),
        });
      }
    );
  });
}

export const exportAllWorkspacesHandlers = {
  exportAndPush: async () => {
    try {
      const exportDir = persistentConfig.get('exportDirectory') as string;

      if (!exportDir) {
        return {
          error: 'EXPORT_DIRECTORY_NOT_CONFIGURED',
          message: 'Please configure export directory in settings first',
        };
      }

      if (!fs.existsSync(exportDir)) {
        return {
          error: 'EXPORT_DIRECTORY_NOT_FOUND',
          message: `Export directory does not exist: ${exportDir}`,
        };
      }

      const gitDir = path.join(exportDir, '.git');
      if (!fs.existsSync(gitDir)) {
        return {
          error: 'NOT_A_GIT_REPOSITORY',
          message:
            'The export directory is not a Git repository. Please run "git init" and set a remote first.',
        };
      }

      const workspacesBasePath = await getWorkspacesBasePath();

      if (!fs.existsSync(workspacesBasePath)) {
        return {
          error: 'NO_WORKSPACES',
          message: 'No workspaces found',
        };
      }

      const workspacesDir = path.join(workspacesBasePath, 'local');
      if (!fs.existsSync(workspacesDir)) {
        return {
          error: 'NO_WORKSPACES',
          message: 'No workspaces found',
        };
      }

      const entries = await fs.promises.readdir(workspacesDir, {
        withFileTypes: true,
      });
      for (const entry of entries) {
        if (!entry.isDirectory()) {
          continue;
        }

        const workspaceId = entry.name;
        const srcPath = path.join(workspacesDir, workspaceId);
        if (!fs.existsSync(path.join(srcPath, 'storage.db'))) {
          continue;
        }

        const workspaceExportDir = path.join(exportDir, workspaceId);
        try {
          await fs.promises.rm(workspaceExportDir, {
            recursive: true,
            force: true,
          });
        } catch (err) {
          console.warn(
            `Failed to remove old export directory ${workspaceExportDir}:`,
            err
          );
        }

        await fs.promises.cp(srcPath, workspaceExportDir, {
          recursive: true,
          filter: src => {
            const filename = path.basename(src);
            return !['storage.db', 'storage.db-wal', 'storage.db-shm'].includes(
              filename
            );
          },
        });

        const dbPath = path.join(srcPath, 'storage.db');
        const targetDbPath = path.join(workspaceExportDir, 'storage.db');
        if (fs.existsSync(dbPath)) {
          try {
            const db = new Database(dbPath, { readonly: true });
            await db.backup(targetDbPath);
            db.close();
          } catch (err) {
            console.error(
              `Failed to safely backup DB for workspace ${workspaceId}:`,
              err
            );
          }
        }
      }

      const gitResult = await runGitCommand('git add -A', exportDir);
      if (!gitResult.success) {
        return {
          error: 'GIT_ADD_FAILED',
          message: `Failed to add files: ${gitResult.error}`,
        };
      }

      const commitResult = await runGitCommand(
        'git commit -m "Update all workspaces"',
        exportDir
      );
      if (!commitResult.success) {
        if (
          commitResult.output.includes('nothing to commit') ||
          commitResult.output.includes('working tree clean')
        ) {
          return {
            success: true,
            message: 'No changes to commit',
          };
        }
        return {
          error: 'GIT_COMMIT_FAILED',
          message: `Failed to commit: ${
            commitResult.error || commitResult.output
          }`,
        };
      }

      const pushResult = await runGitCommand('git push', exportDir);
      if (!pushResult.success) {
        return {
          error: 'GIT_PUSH_FAILED',
          message: `Failed to push: ${pushResult.error}`,
        };
      }

      return {
        success: true,
        message: 'Successfully exported all workspaces and pushed',
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        error: 'UNEXPECTED_ERROR',
        message: `An unexpected error occurred: ${message}`,
      };
    }
  },
  getExportDirectory: async () => {
    return persistentConfig.get('exportDirectory') as string;
  },
  setExportDirectory: async (_, dir: string) => {
    persistentConfig.patch('exportDirectory', dir);
    return { success: true };
  },
} satisfies NamespaceHandlers;
