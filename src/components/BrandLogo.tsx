import type { ImgHTMLAttributes } from 'react';

/**
 * Full VOW logo cropped directly from the founder-supplied artwork.
 * Splash surfaces use the supplied image; launcher icons remain unchanged.
 */
export function BrandLogo(props: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'>) {
  const { style, ...rest } = props;
  return (
    <img
      {...rest}
      className={['vow-brand-logo', props.className].filter(Boolean).join(' ')}
      src="/vow-logo.png"
      alt={props.alt || 'VOW'}
      draggable={false}
      decoding="async"
      style={{ ...style }}
    />
  );
}
