import React, { useEffect, useState } from 'react';

export function AboutFooter(): React.JSX.Element {
  const [version, setVersion] = useState('');

  useEffect(() => {
    window.settingsApi.getAppInfo().then((info) => setVersion(info.version));
  }, []);

  return (
    <div className="footer-note about-footer">
      <div className="about-version">AI Typing{version ? ` v${version}` : ''}</div>
      <div>
        Lưu ý Windows: bật{' '}
        <b>
          Settings → Privacy &amp; security → Microphone → Let desktop apps access your
          microphone
        </b>
        .
      </div>
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault();
          window.settingsApi.openLogFolder();
        }}
      >
        Mở thư mục nhật ký học tập
      </a>
    </div>
  );
}
