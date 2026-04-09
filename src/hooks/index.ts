/**
 * Centralized hooks barrel exports
 * Allows importing from @/hooks/player, @/hooks/queue, @/hooks/search
 * or @/hooks for backward compatibility
 */

// Player hooks
export { usePlayerControls } from "./player/usePlayerControls";
export { useYouTubePlayer } from "./player/useYouTubePlayer";

// Queue hooks
export { useQueueManagement } from "./queue/useQueueManagement";

// Search hooks
export { useSearch } from "./search/useSearch";

// Socket hook
export { useQueueSocket } from "./useQueueSocket";
