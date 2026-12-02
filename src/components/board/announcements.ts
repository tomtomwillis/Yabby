import { postFilmAnnouncementViaApi, type Board } from '../../api/areas/boards';
import type { Message } from '../../types/firestore';
import { asBoardDoc, mapMessageDoc } from './boardData';

/** Admin-only: the Film Club Bot's post for this month. 1 announces the film,
 *  2 is the voting reminder, 3 announces next month's pick. The server builds
 *  the post (utils/filmBot.js) and refuses with its reason. Resolves to the
 *  post as the board shows it. */
export async function postFilmAnnouncement(board: Board, variant: 1 | 2 | 3, uid: string): Promise<{ message: Message }> {
  const posted = await postFilmAnnouncementViaApi(board, variant);
  return { message: mapMessageDoc(asBoardDoc(posted), uid) };
}
