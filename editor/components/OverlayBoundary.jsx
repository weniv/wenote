"use client";

import { Component } from "react";

/**
 * 편집기 위 메뉴·핸들(블록 핸들, 표 조작, 슬래시·서식 메뉴)의 오류를 그 자리에서 막는다.
 * 이 UI에서 오류가 나도 페이지 전체가 오류 화면으로 바뀌어 쓰던 글을 잃지 않게, 해당 UI만 잠시 숨기고
 * 다음 편집(트랜잭션) 때 다시 그린다.
 */
class OverlayBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error(`[편집기 ${this.props.name}]`, error);
    this.props.editor?.once("transaction", () => this.setState({ failed: false }));
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default OverlayBoundary;
