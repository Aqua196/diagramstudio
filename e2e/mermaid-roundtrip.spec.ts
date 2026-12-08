import { expect, test } from '@playwright/test'
import { freshHome, newBlank } from './helpers'

test('应用导出的 Mermaid 文件可以重新导入两行节点文字', async ({ page }) => {
  await freshHome(page)
  await newBlank(page, 'flowchart')
  await page.locator('button.ds-dock-shape').first().click()
  const editor = page.locator('.ds-text-editor')
  await editor.fill('第一行\n第二行')
  await editor.press('Enter')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await page.getByRole('radio', { name: /Mermaid/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: '导出', exact: true }).click()
  const file = await download
  await page.getByRole('button', { name: '返回首页', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '导入', exact: true }).click()
  await page.getByRole('menuitem', { name: '导入 Mermaid 流程图' }).click()
  await (await chooser).setFiles((await file.path())!)
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
  await expect(page.locator('.react-flow__node')).toContainText('第一行')
  await expect(page.locator('.react-flow__node')).toContainText('第二行')
})
