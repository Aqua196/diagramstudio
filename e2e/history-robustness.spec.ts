import { expect, test } from '@playwright/test'
import { freshHome, newBlank } from './helpers'

test('同伴删除同一协作文档里的节点后，本地仍可撤销较早改名', async ({
  page: a,
  browser,
  baseURL,
}) => {
  const other = await browser.newContext({ reducedMotion: 'reduce', baseURL })
  try {
    const b = await other.newPage()
    const errors: string[] = []
    a.on('pageerror', (e) => errors.push(e.message))
    await freshHome(a)
    await newBlank(a, 'flowchart')
    const title = a.locator('.ds-title')
    const initial = await title.textContent()
    await a.locator('.ds-dock-shape').first().click()
    await a.locator('.ds-text-editor').fill('初始节点')
    await a.locator('.ds-text-editor').press('Enter')
    await a.getByRole('button', { name: '分享', exact: true }).click()
    await a.getByRole('button', { name: '开启协作并生成链接' }).click()
    await expect(a.locator('.ds-share-status')).toContainText('已连接')
    await b.goto(a.url())
    await expect(b.locator('.react-flow__node')).toContainText('初始节点')
    await a.keyboard.press('Escape')
    await title.click()
    await a.locator('.ds-title-input').fill('协作重命名')
    await a.locator('.ds-title-input').press('Enter')
    await expect(b.locator('.ds-title')).toHaveText('协作重命名')
    await a.locator('.react-flow__node').first().dblclick()
    await a.locator('.ds-text-editor').fill('本地文字')
    await a.locator('.ds-text-editor').press('Enter')
    await expect(b.locator('.react-flow__node')).toContainText('本地文字')
    await b.locator('.react-flow__node').first().click()
    await b.keyboard.press('Delete')
    await expect(a.locator('.react-flow__node')).toHaveCount(0)
    await a.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(title).toHaveText(initial ?? '')
    await expect(b.locator('.ds-title')).toHaveText(initial ?? '')
    await expect(a.locator('.react-flow__node')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await other.close()
  }
})
