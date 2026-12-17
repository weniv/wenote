// 하위 항목이 있는 목록 항목 끝에서 Enter (위룸, 11/18 요청)
//
// "* 가" 아래에 "  * 나"가 있을 때 "가" 끝에서 Enter를 치면, ProseMirror 기본(splitListItem)은 "가" 다음에 새 항목을 만들고
// "가"의 하위 목록을 통째로 새 항목 밑으로 옮겼다. 들여쓰기는 같아 보여도 "나"는 "가"가 아니라 새 빈 항목의 하위가 되어,
// 사용자에게는 "원래 하위가 새 줄의 하위로 들어갔다"로 보였다 (새 항목에 글을 치면 "나"가 그 밑에 딸려 있다).
// 새 항목을 "가"의 첫 하위 항목으로 넣는다: "나"는 그대로 "가"의 하위이고, 새 줄은 "나"와 같은 깊이 맨 앞이다.
// 커서가 글 가운데면 커서 뒤 글을 새 하위 항목으로 옮긴다. 줄 맨 앞(빈 항목 포함)은 기본 동작(위에 빈 항목·목록 끝내기) 그대로.
import { Extension } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { mentionMenuKey } from "./mentions";
import { slashMenuKey } from "./slashCommand";

const ITEM_TYPES = new Set(["listItem", "taskItem"]);
const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList"]);

/** 하위 목록이 있는 항목의 첫 문단에서 Enter: 새 항목을 하위 목록 맨 앞에 넣는다. 해당하지 않으면 false */
export const enterIntoChildren = (state, dispatch) => {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const { $from } = selection;
  const block = $from.parent;
  if (block.type.name !== "paragraph" || $from.parentOffset === 0 || $from.depth < 2) return false;
  const item = $from.node(-1);
  if (!ITEM_TYPES.has(item.type.name) || $from.index(-1) !== 0 || item.childCount < 2) return false;
  const nested = item.child(1);
  if (!LIST_TYPES.has(nested.type.name) || !nested.childCount) return false;
  const childType = nested.firstChild.type;
  const paragraph = block.type.create(null, block.content.cut($from.parentOffset));
  // 할 일 항목은 체크하지 않은 새 항목 (속성은 기본값)
  const newItem = childType.createAndFill(null, paragraph);
  if (!newItem) return false;
  if (dispatch) {
    const insertAt = $from.after() + 1;
    const tailSize = $from.end() - $from.pos;
    const tr = state.tr.insert(insertAt, newItem).delete($from.pos, $from.end());
    // 새 항목(+1) 안 문단(+1)의 맨 앞
    tr.setSelection(TextSelection.create(tr.doc, insertAt - tailSize + 2));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const ListEnterChildren = Extension.create({
  name: "listEnterChildren",
  // 목록 항목 기본 Enter(splitListItem, 100)보다 먼저 받는다. 슬래시·멘션 메뉴가 열렸으면 메뉴가 받게 둔다
  priority: 101,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { state } = this.editor;
        if (slashMenuKey.getState(state)?.active || mentionMenuKey.getState(state)?.active) return false;
        return enterIntoChildren(state, (tr) => this.editor.view.dispatch(tr));
      },
    };
  },
});
