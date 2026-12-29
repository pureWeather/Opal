import { ChevronLeft } from 'lucide-react';
import { useIsMobile } from '../hooks/useMediaQuery';
import { useUIActions } from '../state/store';

export function BackButton({ always = false }: { always?: boolean }) {
  const isMobile = useIsMobile();
  const { goBack } = useUIActions();

  if (!isMobile && !always) return null;
  if (isMobile) {
    return (
      <button type="button" className="icon-btn m-back" aria-label="返回" onClick={goBack}>
        <ChevronLeft size={19} />
      </button>
    );
  }
  return (
    <button type="button" className="back-btn" onClick={goBack}>
      <ChevronLeft size={16} />
      <span>返回</span>
    </button>
  );
}
