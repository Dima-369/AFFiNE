import { Button, notify } from '@affine/component';
import {
  SettingHeader,
  SettingRow,
  SettingWrapper,
} from '@affine/component/setting-components';
import { useAsyncCallback } from '@affine/core/components/hooks/affine-async-hooks';
import { apis } from '@affine/electron-api';
import { useI18n } from '@affine/i18n';
import { useEffect, useState } from 'react';

export const ExportDirectorySetting = () => {
  const t = useI18n();
  const [exportDir, setExportDir] = useState('');

  useEffect(() => {
    if (BUILD_CONFIG.isElectron && apis) {
      apis.exportAllWorkspaces
        .getExportDirectory()
        .then(dir => {
          if (dir) {
            setExportDir(dir);
          }
        })
        .catch(console.error);
    }
  }, []);

  const handleSelectDirectory = useAsyncCallback(async () => {
    if (!BUILD_CONFIG.isElectron || !apis) {
      return;
    }
    const result = await apis.dialog.showOpenDialog({
      properties: ['openDirectory'],
    });
    if (result && !result.canceled && result.filePaths?.[0]) {
      const selectedDir = result.filePaths[0];
      setExportDir(selectedDir);
      await apis.exportAllWorkspaces.setExportDirectory(selectedDir);
      notify.success({
        title: t['com.affine.settings.exportDirectory.saved'](),
      });
    }
  }, [t]);

  const handleClearDirectory = useAsyncCallback(async () => {
    if (!BUILD_CONFIG.isElectron || !apis) {
      return;
    }
    setExportDir('');
    await apis.exportAllWorkspaces.setExportDirectory('');
    notify.success({
      title: t['com.affine.settings.exportDirectory.cleared'](),
    });
  }, [t]);

  return (
    <>
      <SettingHeader
        title={t['com.affine.settings.exportDirectory']()}
        subtitle={t['com.affine.settings.exportDirectory.subtitle']()}
        data-testid="export-directory-title"
      />
      <SettingWrapper>
        <SettingRow
          label={t['com.affine.settings.exportDirectory.path']()}
          desc={t['com.affine.settings.exportDirectory.pathDesc']()}
        >
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button
              onClick={handleSelectDirectory}
              data-testid="export-directory-select"
            >
              {t['com.affine.settings.exportDirectory.select']()}
            </Button>
            {exportDir && (
              <Button
                onClick={handleClearDirectory}
                data-testid="export-directory-clear"
              >
                {t['com.affine.settings.exportDirectory.clear']()}
              </Button>
            )}
          </div>
        </SettingRow>
        {exportDir && (
          <SettingRow
            label={t['com.affine.settings.exportDirectory.current']()}
          >
            <code
              style={{
                fontSize: '12px',
                color: 'var(--affine-text-secondary)',
              }}
            >
              {exportDir}
            </code>
          </SettingRow>
        )}
      </SettingWrapper>
    </>
  );
};
