/** 4:3 box that shows the whole photo over a blurred copy of itself, whatever its shape. */
export function PhotoFrame({
  src,
  alt,
  className = '',
  onError,
}: {
  src: string;
  alt: string;
  className?: string;
  onError?: () => void;
}) {
  return (
    <span className={`photo-frame ${className}`}>
      <img className="photo-blur" src={src} alt="" aria-hidden="true" loading="lazy" />
      <img src={src} alt={alt} loading="lazy" onError={onError} />
    </span>
  );
}
