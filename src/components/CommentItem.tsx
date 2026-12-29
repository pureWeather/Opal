import { memo } from 'react';
import { ChevronDown, ThumbsUp } from 'lucide-react';
import type { FloorEntry } from '../services/commentsCache';
import type { CommentItem } from '../types/music';
import { formatCount } from '../utils/format';
import { Cover } from './Cover';

function formatCommentTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear()) {
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function commentMetaLine(item: CommentItem): string {
  const timeLabel = item.timeText || formatCommentTime(item.timeMs);
  return `${timeLabel}${item.location ? ` · ${item.location}` : ''}`;
}

interface CommentFloorProps {
  item: CommentItem;
  floor: FloorEntry;
  onFetchReplies: (
    item: CommentItem,
    pageNum: number,
    cursor: string | null,
    append: boolean,
  ) => void;
  onCollapse: (itemId: string) => void;
}

const CommentFloorReplies = memo(function CommentFloorReplies({
  item,
  floor,
  onFetchReplies,
  onCollapse,
}: CommentFloorProps) {
  return (
    <div className="cmt-floor">
      {floor.loading && floor.items.length === 0 ? (
        <div className="cmt-floor-skel" aria-busy="true">
          <div className="skel skel-line sm w44" />
          <div className="skel skel-line w72" />
        </div>
      ) : floor.error && floor.items.length === 0 ? (
        <div className="cmt-floor-err">
          <span>加载失败</span>
          <button
            type="button"
            className="cmt-floor-btn"
            onClick={() => onFetchReplies(item, 1, null, false)}
          >
            重试
          </button>
        </div>
      ) : (
        <>
          <ul className="cmt-replies">
            {floor.items.map((reply) => {
              const replyMeta = commentMetaLine(reply);
              return (
                <li key={reply.id} className="cmt-reply">
                  <Cover url={reply.avatarUrl} className="cmt-reply-avatar" iconSize={13} />
                  <div className="cmt-reply-main min0">
                    <div className="cmt-reply-user ellipsis">
                      {reply.userName}
                      {reply.replied && (
                        <span className="cmt-reply-to ellipsis">
                          {' '}回复 {reply.replied.userName}
                        </span>
                      )}
                    </div>
                    <p className="cmt-text">{reply.content}</p>
                    <div className="cmt-reply-foot">
                      {replyMeta && <span className="cmt-time ellipsis">{replyMeta}</span>}
                      <span className="cmt-likes tnum">
                        <ThumbsUp size={11} />
                        {formatCount(reply.likedCount)}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="cmt-floor-foot">
            {floor.hasMore && !floor.error && (
              <button
                type="button"
                className="cmt-floor-btn"
                disabled={floor.loading}
                onClick={() => onFetchReplies(item, floor.page + 1, floor.nextCursor, true)}
              >
                {floor.loading ? '加载中…' : '展开更多回复'}
              </button>
            )}
            {floor.error && floor.items.length > 0 && (
              <>
                <span className="cmt-floor-err-text">加载失败</span>
                <button
                  type="button"
                  className="cmt-floor-btn"
                  onClick={() => onFetchReplies(item, floor.page + 1, floor.nextCursor, true)}
                >
                  重试
                </button>
              </>
            )}
            <button
              type="button"
              className="cmt-floor-btn"
              onClick={() => onCollapse(item.id)}
            >
              收起回复
            </button>
          </div>
        </>
      )}
    </div>
  );
});

export interface CommentItemRowProps {
  item: CommentItem;
  floor: FloorEntry | undefined;
  onToggleFloor: (item: CommentItem) => void;
  onFetchReplies: (
    item: CommentItem,
    pageNum: number,
    cursor: string | null,
    append: boolean,
  ) => void;
  onCollapseFloor: (itemId: string) => void;
}

export const CommentItemRow = memo(function CommentItemRow({
  item,
  floor,
  onToggleFloor,
  onFetchReplies,
  onCollapseFloor,
}: CommentItemRowProps) {
  const floorOpen = Boolean(floor?.open);
  const replied = item.replied;
  const metaLine = commentMetaLine(item);

  return (
    <li className="cmt-item">
      <Cover url={item.avatarUrl} className="cmt-avatar" iconSize={17} />
      <div className="cmt-item-main min0">
        <div className="cmt-item-head">
          <span className="cmt-user ellipsis">{item.userName}</span>
          <span className="cmt-likes tnum">
            <ThumbsUp size={12} />
            {formatCount(item.likedCount)}
          </span>
        </div>
        {metaLine && <div className="cmt-time ellipsis">{metaLine}</div>}
        <p className="cmt-text">{item.content}</p>

        {replied && (
          <div className="cmt-quote">
            @{replied.userName}：{replied.content}
          </div>
        )}

        {item.replyCount > 0 && (
          <button
            type="button"
            className={`cmt-reply-toggle${floorOpen ? ' on' : ''}`}
            aria-expanded={floorOpen}
            onClick={() => onToggleFloor(item)}
          >
            <span>{floorOpen ? '收起回复' : `展开 ${item.replyCount} 条回复`}</span>
            <ChevronDown size={13} />
          </button>
        )}

        {floorOpen && floor && (
          <CommentFloorReplies
            item={item}
            floor={floor}
            onFetchReplies={onFetchReplies}
            onCollapse={onCollapseFloor}
          />
        )}
      </div>
    </li>
  );
});
