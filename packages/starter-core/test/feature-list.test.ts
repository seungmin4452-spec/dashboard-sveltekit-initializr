import { describe, expect, it } from 'vitest';
import { parseFeatureList } from '../src/feature-list.ts';
import * as pure from '../src/pure.ts';
import * as index from '../src/index.ts';

describe('parseFeatureList', () => {
  it('쉼표로 나눈다', () => {
    expect(parseFeatureList('auth,log')).toEqual(['auth', 'log']);
    expect(parseFeatureList('auth')).toEqual(['auth']);
  });

  it('앞뒤 공백을 지운다', () => {
    expect(parseFeatureList('  auth , log\t,\ncrud ')).toEqual(['auth', 'log', 'crud']);
  });

  it('빈 값을 버린다', () => {
    expect(parseFeatureList('')).toEqual([]);
    expect(parseFeatureList(' ')).toEqual([]);
    expect(parseFeatureList(',,')).toEqual([]);
    expect(parseFeatureList(',auth,, ,log,')).toEqual(['auth', 'log']);
  });

  it('중복은 처음 나온 순서대로 하나만 남긴다', () => {
    expect(parseFeatureList('auth,auth')).toEqual(['auth']);
    expect(parseFeatureList('log,auth,log, auth ,db')).toEqual(['log', 'auth', 'db']);
  });

  it('대소문자는 바꾸지 않는다(검사는 checkRequest 몫)', () => {
    expect(parseFeatureList('Auth,auth')).toEqual(['Auth', 'auth']);
  });

  it('pure·index에서 내보낸다', () => {
    expect(pure.parseFeatureList).toBe(parseFeatureList);
    expect(index.parseFeatureList).toBe(parseFeatureList);
  });
});
