import { escapeLike, sanitizeInput, sanitizeObject } from './sanitize';

describe('escapeLike', () => {
  it('escape các ký tự đặc biệt của LIKE bằng dấu !', () => {
    expect(escapeLike('50%_off!')).toBe('50!%!_off!!');
  });

  it('không thay đổi chuỗi thường', () => {
    expect(escapeLike('Nguyen Van A')).toBe('Nguyen Van A');
  });

  it('trả nguyên giá trị không phải string', () => {
    expect(escapeLike(123 as any)).toBe(123);
  });
});

describe('sanitizeInput', () => {
  it('trả nguyên giá trị không phải string', () => {
    expect(sanitizeInput(123 as any)).toBe(123);
    expect(sanitizeInput(null as any)).toBe(null);
  });

  it('chuỗi rỗng trả chuỗi rỗng', () => {
    expect(sanitizeInput('')).toBe('');
  });

  it('bóc toàn bộ HTML tag, giữ text', () => {
    expect(sanitizeInput('<b>xin chào</b>')).toBe('xin chào');
  });

  it('loại bỏ script và nội dung bên trong', () => {
    const result = sanitizeInput('<script>alert(1)</script>hello');
    expect(result).not.toContain('<script');
    expect(result).not.toContain('alert(1)');
    expect(result).toContain('hello');
  });

  it('escape ký tự & < > còn lại (không còn ký tự thô)', () => {
    const amp = sanitizeInput('a & b');
    // sanitize-html encode & thành &amp; rồi textFilter encode lần nữa (known issue).
    expect(amp).toContain('&amp;');
    expect(amp).not.toContain('& ');

    const angle = sanitizeInput('1 < 2 > 0');
    expect(angle).not.toContain('<');
    expect(angle).not.toContain('>');
  });

  it('bóc ảnh chứa handler XSS', () => {
    const result = sanitizeInput('<img src=x onerror=alert(1)>');
    expect(result).not.toContain('<img');
    expect(result).not.toContain('onerror');
  });
});

describe('sanitizeObject', () => {
  it('sanitize đệ quy string trong object/array', () => {
    const input = {
      name: '<b>A</b>',
      count: 3,
      active: true,
      nested: { note: '<i>B</i>' },
      list: ['<b>C</b>', 5],
    };

    expect(sanitizeObject(input)).toEqual({
      name: 'A',
      count: 3,
      active: true,
      nested: { note: 'B' },
      list: ['C', 5],
    });
  });

  it('trả nguyên giá trị không phải object', () => {
    expect(sanitizeObject(null)).toBe(null);
    expect(sanitizeObject('text')).toBe('text');
  });
});
