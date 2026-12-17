import { Component } from "react";

const api = window.wenote;

/**
 * 화면을 그리다 오류가 나면 빈 창 대신 안내를 띄운다.
 * 앱 화면(App)이 사라져 창 닫기 요청에 답할 곳이 없어지므로, 여기서 대신 답해 창을 닫을 수 있게 한다.
 * 쓰던 글은 자동 보관본에 남아 있다가 다시 불러올 때 되살린다.
 */
class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error("[wenote] 화면 오류", error);
    if (!api || this.offClose) return;
    // 고친 내용은 자동 보관본에 맡기고 닫는다 (보관본은 지우지 않는다)
    this.offClose = api.on("app:close-request", (action) => {
      if (action === "check") api.answerCloseCheck(false);
      else api.answerClose(true);
    });
  }

  componentWillUnmount() {
    this.offClose?.();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="app-error" role="alert">
        <h1>화면을 그리다 문제가 생겼어요.</h1>
        <p>쓰던 글은 이 컴퓨터의 자동 보관본에 남아 있어요. 다시 불러오면 이어서 쓸 수 있어요.</p>
        <p className="app-error-detail">{String(error?.message || error)}</p>
        <button type="button" onClick={() => window.location.reload()}>
          다시 불러오기
        </button>
      </div>
    );
  }
}

export default ErrorBoundary;
