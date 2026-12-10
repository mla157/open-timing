import { useI18n } from '../../i18n';

/**
 * A decorative race-day graphic: three participants' finish times from the start line,
 * their finish-time bars ranked 1-2-3. Pure SVG with token colours; the meaning is carried
 * by the legend below, the graphic itself is hidden from assistive technology.
 */
export function TimingInfographic() {
  const { t } = useI18n();
  return (
    <figure className="infographic">
      <svg
        className="infographic__svg"
        viewBox="0 0 640 190"
        role="presentation"
        aria-hidden="true"
        focusable="false"
      >
        {/* the start line; each bar is one participant's time up to the tap at the finish */}
        <line
          className="infographic__line infographic__line--dashed"
          x1="70"
          y1="28"
          x2="70"
          y2="162"
        />
        {/* finish-time bars, ranked */}
        <rect className="infographic__bar" x="70" y="46" width="300" height="22" rx="11" />
        <rect
          className="infographic__bar infographic__bar--dim"
          x="70"
          y="84"
          width="380"
          height="22"
          rx="11"
        />
        <rect
          className="infographic__bar infographic__bar--dimmer"
          x="70"
          y="122"
          width="460"
          height="22"
          rx="11"
        />
        {/* the tap at the finish line of each bar */}
        <circle className="infographic__tap" cx="370" cy="57" r="4" />
        <circle className="infographic__tap" cx="450" cy="95" r="4" />
        <circle className="infographic__tap" cx="530" cy="133" r="4" />
        {/* rank chips */}
        <g className="infographic__rank">
          <circle cx="404" cy="57" r="13" />
          <text x="404" y="61" textAnchor="middle">
            1
          </text>
        </g>
        <g className="infographic__rank">
          <circle cx="484" cy="95" r="13" />
          <text x="484" y="99" textAnchor="middle">
            2
          </text>
        </g>
        <g className="infographic__rank">
          <circle cx="564" cy="133" r="13" />
          <text x="564" y="137" textAnchor="middle">
            3
          </text>
        </g>
      </svg>
      <figcaption className="infographic__caption">
        <ul className="infographic__legend">
          <li>
            <span className="infographic__dot infographic__dot--line" aria-hidden="true" />
            {t('home.legend.startLine')}
          </li>
          <li>
            <span className="infographic__dot infographic__dot--bar" aria-hidden="true" />
            {t('home.legend.bars')}
          </li>
          <li>
            <span className="infographic__dot infographic__dot--rank" aria-hidden="true" />
            {t('home.legend.rank')}
          </li>
        </ul>
        <p className="infographic__text">{t('home.infographicCaption')}</p>
      </figcaption>
    </figure>
  );
}
