// The rule it guards: every page shared as a link shows a picture (src/share-picture.ts; the test chat, 2026-12-01).
import {describe, expect, it} from 'vitest';
import {SHARE_PICTURE, withSharePicture} from '../src/share-picture.ts';

const Site = 'https://music.hubnx.com';

describe('the share picture', () => {
  it('goes into a page before </head>, by the site\'s full address, as a large card', () => {
    const out = withSharePicture('<html><head><title>x</title></head><body></body></html>', Site);
    expect(out).toContain(`<meta property="og:image" content="${Site}${SHARE_PICTURE.path}" />`);
    expect(out).toContain('<meta property="og:image:width" content="1200" />');
    expect(out).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(out.indexOf('og:image')).toBeLessThan(out.indexOf('</head>'));
  });

  it('leaves a page that names its own picture as it is', () => {
    const page = '<head><meta property="og:image" content="https://x/y.png" /></head>';
    expect(withSharePicture(page, Site)).toBe(page);
  });

  it('refuses a page with no head rather than leaving it without a picture', () => {
    expect(() => withSharePicture('<p>no head</p>', Site)).toThrow('SHARE_PICTURE_NO_HEAD');
  });
});
