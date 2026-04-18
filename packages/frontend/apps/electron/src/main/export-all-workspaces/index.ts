import { exec } from 'node:child_process';
import path from 'node:path';

import fs from 'fs-extra';

import { getDocStoragePool } from '../../helper/nbstore/handlers';
import { getWorkspacesBasePath } from '../../helper/workspace/meta';
import { persistentConfig } from '../config-storage/persist';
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

        const universalId = `@peer(local);@type(workspace);@id(${workspaceId});`;
        const affineFileName = `workspace_${workspaceId}.affine`;
        const targetPath = path.join(exportDir, affineFileName);
        const tempPath = `${targetPath}.${Date.now()}.tmp`;

        const pool = getDocStoragePool();
        try {
          await pool.connect(universalId, path.join(srcPath, 'storage.db'));
          await pool.checkpoint(universalId);
          await pool.vacuumInto(universalId, tempPath);
          await pool.disconnect(universalId);
          if (await fs.pathExists(targetPath)) {
            await fs.remove(targetPath);
          }
          await fs.move(tempPath, targetPath);
        } catch (err) {
          console.error(`Failed to export workspace ${workspaceId}:`, err);
          if (await fs.pathExists(tempPath)) {
            await fs.remove(tempPath);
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
