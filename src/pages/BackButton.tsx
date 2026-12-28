import { ChevronLeft } from 'lucide-react';
import { useIsMobile } from '../hooks/useMediaQuery';
import { useApp } from '../state/store';

export function BackButton({ always = false }: { always?: boolean }) {
  const isMobile = useIsMobile();
  const app = useApp();
  if (!isMobile && !always) return null;
  if (isMobile) {
    return (
      <button type="button" className="icon-btn m-back" aria-label="返回" onClick={() => app.goBack()}>
        <ChevronLeft size={19} />
      </button>
    );
  }
  return (
    <button type="button" className="back-btn" onClick={() => app.goBack()}>
      <ChevronLeft size={16} />
      <span>返回</span>
    </button>
  );
}
