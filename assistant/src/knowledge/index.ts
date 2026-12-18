import { Knowledge, DataSource } from '@botpress/runtime'

const docs = DataSource.Directory.fromPath('src/knowledge/docs', {
  id: 'vrush-docs',
  filter: (filePath) => filePath.endsWith('.md'),
})

export const VRushDocs = new Knowledge({
  name: 'vrush-docs',
  description: 'Where each V-Rush feature is (Annotate, Studio, Matcher, ...) and computer vision basics.',
  sources: [docs],
})
