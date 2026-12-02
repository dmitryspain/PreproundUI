import { googlePicture } from './google-picture';

describe('googlePicture', () => {
  it('keeps a photo of Google', () => {
    const url = 'https://lh3.googleusercontent.com/a/x=s96-c';
    expect(googlePicture(url)).toBe(url);
  });

  it.each([
    undefined,
    '',
    'x',
    'http://lh3.googleusercontent.com/a',
    'https://lh3.googleusercontent.com.evil.example/a',
    'https://evil.example/lh3.googleusercontent.com',
    'https://lh3.googleusercontent.com@evil.example/a',
    'javascript:alert(1)',
    'data:image/png;base64,AA',
  ])('drops %s', (value) => expect(googlePicture(value)).toBeUndefined());
});
