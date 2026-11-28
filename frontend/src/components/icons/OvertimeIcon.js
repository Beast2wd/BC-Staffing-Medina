// Department's overtime mark (clock + plus) rendered through a CSS mask so it takes the surrounding text colour like a lucide icon
const mask = { WebkitMaskImage: 'url(/overtime-icon.png)', maskImage: 'url(/overtime-icon.png)', WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', WebkitMaskPosition: 'center', maskPosition: 'center', backgroundColor: 'currentColor' };

export const OvertimeIcon = ({ className = 'h-4 w-4', ...rest }) => (
  <span aria-hidden="true" className={`inline-block shrink-0 align-[-0.125em] ${className}`} style={mask} {...rest} />
);
