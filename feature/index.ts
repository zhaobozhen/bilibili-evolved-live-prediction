import { defineComponentMetadata } from '@/components/define'
import { liveUrls } from '@/core/utils/urls'

export const component = defineComponentMetadata({
  name: 'livePrediction',
  displayName: '直播预言（竞猜）',
  author: { name: 'maclve（原脚本）', link: 'https://greasyfork.org/scripts/605089' },
  tags: [componentsTags.live],
  urlInclude: liveUrls,
  instantStyles: [{ name: 'livePrediction', style: () => import('./prediction.scss') }],
  entry: none,
  reload: none,
  unload: none,
  widget: {
    component: () => import('./PredictionPanel.vue').then(m => m.default),
  },
})
