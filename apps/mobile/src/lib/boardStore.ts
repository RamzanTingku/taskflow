import type { BoardDTO, TaskDTO } from "@taskflow/shared";
import { useSyncExternalStore } from "react";
import { api } from "./api";

/** Tiny external store holding the open board, shared by the board and ticket screens. */
type State = { board: BoardDTO | null; tasks: TaskDTO[]; flashId: string | null };
let state: State = { board: null, tasks: [], flashId: null };
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

export const boardStore = {
  get: () => state,
  subscribe(fn: () => void) {
    subs.add(fn);
    return () => subs.delete(fn);
  },
  async load(boardId: string) {
    const board = await api<BoardDTO>(`/boards/${boardId}`);
    state = { ...state, board, tasks: board.tasks };
    emit();
  },
  upsert(t: TaskDTO, flash = false) {
    state = { ...state, tasks: [...state.tasks.filter((x) => x.id !== t.id), t], flashId: flash ? t.id : state.flashId };
    emit();
    if (flash)
      setTimeout(() => {
        if (state.flashId === t.id) {
          state = { ...state, flashId: null };
          emit();
        }
      }, 900);
  },
  remove(id: string) {
    state = { ...state, tasks: state.tasks.filter((t) => t.id !== id) };
    emit();
  },
  setBoard(board: BoardDTO) {
    state = { ...state, board };
    emit();
  },
};

export const useBoard = () => useSyncExternalStore(boardStore.subscribe, boardStore.get, boardStore.get);
