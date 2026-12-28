import { Fragment, useRef } from 'react';
import type { AlertKind } from '../audio/sounds';
import { alertCategories } from './alertCategories';

const instructions: Record<AlertKind, { name: string; text: string }> = {
  yanus: { name: '솔 야누스', text: '화면 오른쪽 위에서 자동으로 찾습니다. 남은 시간이 설정값 이하가 되면 한 번 알립니다.' },
  rune: { name: '미니맵 룬', text: '미리보기에서 지도 전체를 드래그하세요. 룬 알림이 끝나면 5분간 탐색을 멈춥니다.' },
  buff: { name: '사냥 멈춤', text: '방식을 하나 선택하세요. 경험치와 MP는 화면 하단 중앙에서 자동으로 찾습니다.' },
  booster: { name: '부스터 종료', text: '상단 중앙의 타이머를 자동으로 찾습니다. 0.00초가 되거나 타이머가 사라지면 한 번 알립니다.' },
};

export function UsageGuide() {
  const dialog = useRef<HTMLDialogElement>(null);

  return <>
    <button type="button" className="guide-button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <circle cx="12" cy="12" r="9.5" />
        <path d="M9.4 9a2.6 2.6 0 1 1 4.2 2.1Q12 12.2 12 13.5M12 17h.01" />
      </svg>
      이용방법
    </button>
    <dialog ref={dialog} className="guide" aria-labelledby="guide-title" onClick={event => {
      if (event.target === event.currentTarget) event.currentTarget.close();
    }}>
      <div className="guide-content">
        <div className="panel-title">
          <h2 id="guide-title">이용방법</h2>
          <button type="button" className="guide-close" aria-label="이용방법 닫기" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <p><strong>화면 공유 시작</strong>을 눌러 게임 창이나 모니터를 선택하세요.</p>
        <p>로그인하고 화면을 공유하면 <strong>마이페이지</strong>에 날짜별 획득 경험치가 기록됩니다. 숫자가 선명한 원본 크기를 권장합니다.</p>
        <p><strong>관심 영역</strong>에서 미니맵과 쿨타임 아이콘만 <strong>드래그로 지정</strong>하세요.</p>
        <p><strong>감지 및 알림</strong>에서 원하는 항목을 켜고 항목별로 알림음과 음량을 설정하세요.</p>
        {alertCategories.map(({ id, title, kinds }) => <section key={id}>
          <h3 className="category-title">{title}</h3>
          <dl>
            {kinds.map(kind => <Fragment key={kind}>
              <div>
                <dt className={kind}>{instructions[kind].name}</dt>
                <dd>{instructions[kind].text}</dd>
              </div>
              {kind === 'buff' && <>
                <div><dt>경험치 변화</dt><dd>경험치가 바뀐 뒤 설정 시간 동안 변화가 없으면 한 번 알립니다.</dd></div>
                <div><dt>마나 소모</dt><dd>MP가 줄어든 뒤 설정 시간 동안 추가 소모가 없으면 한 번 알립니다. 회복은 제외합니다.</dd></div>
                <div><dt>쿨타임 변화</dt><dd>버프나 스킬 아이콘 하나를 지정하세요. 기준 이상인 노란 숫자가 사라지면 대기 후 알립니다. 짧은 쿨타임은 기준을 0으로 두세요.</dd></div>
              </>}
            </Fragment>)}
          </dl>
        </section>)}
        <p><strong>미리보기</strong>에서 휠로 확대·축소하고 <strong>Shift + 드래그</strong>로 이동하세요.</p>
        <p><strong>이미지로 테스트</strong>하면 알림 없이 감지 결과만 표시됩니다.</p>
      </div>
    </dialog>
  </>;
}
