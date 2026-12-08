import { expect, test } from '@playwright/test'
import { freshHome, newBlank } from './helpers'

test.beforeEach(async ({ page }) => {
  await freshHome(page)
  await newBlank(page, 'flowchart')
  await page.locator('button.ds-dock-shape').first().click()
  await expect(page.locator('.ds-text-editor')).toBeFocused()
})

test('Ctrl/Cmd+S 保存正在编辑的文字，且不会多出一条撤销', async ({ page }) => {
  const draft = page.locator('.ds-text-editor')
  const node = page.locator('.react-flow__node')
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    const audit = window as Window & { draftWrites?: number }
    audit.draftWrites = 0
    Storage.prototype.setItem = function (key, value) {
      if (key === 'ds.docs.v1') audit.draftWrites = (audit.draftWrites ?? 0) + 1
      set.call(this, key, value)
    }
  })
  await draft.fill('立即保存的节点')
  await draft.press('Control+s')
  await expect(page.locator('.ds-toast').last()).toContainText(/保存/)
  await expect(draft).toBeFocused()
  expect(await page.evaluate(() => localStorage.getItem('ds.docs.v1'))).toContain('立即保存的节点')
  await draft.press('Enter')
  await page.waitForTimeout(600) // 排除显式保存后仍触发一次 500 ms 防抖
  expect(await page.evaluate(() => (window as Window & { draftWrites?: number }).draftWrites)).toBe(
    1,
  )
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(node).not.toContainText('立即保存的节点')
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(node).toContainText('立即保存的节点')
  await page.reload()
  await expect(node).toContainText('立即保存的节点')
})

test('刷新时保存尚未失焦的文字', async ({ page }) => {
  await page.locator('.ds-text-editor').fill('刷新前的文字')
  await page.reload()
  await expect(page.locator('.react-flow__node')).toContainText('刷新前的文字')
})

test('Escape 放弃草稿，刷新不会恢复取消的内容', async ({ page }) => {
  const draft = page.locator('.ds-text-editor')
  await draft.fill('已取消的文字')
  await draft.press('Escape')
  await page.reload()
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
  await expect(page.locator('.react-flow__node')).not.toContainText('已取消的文字')
})

test('输入法组字时不提前提交或拦截候选确认', async ({ page }) => {
  const draft = page.locator('.ds-text-editor')
  await draft.dispatchEvent('compositionstart')
  await draft.fill('zhong')
  await draft.press('Enter')
  await expect(draft).toBeFocused()
  await draft.press('Control+s')
  await expect(page.locator('.ds-toast')).toHaveCount(0)
  await draft.fill('中文')
  await draft.dispatchEvent('compositionend', { data: '中文' })
  await draft.press('Enter')
  await expect(page.locator('.react-flow__node')).toContainText('中文')
})

test('浏览器后退、前进能恢复离开前仍在编辑的字', async ({ page }) => {
  await page.locator('.ds-text-editor').fill('返回前的文字')
  await page.goBack()
  await expect(page.locator('.ds-doc-card')).toHaveCount(1)
  await page.goForward()
  await expect(page.locator('.react-flow__node')).toContainText('返回前的文字')
})
