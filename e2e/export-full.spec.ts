import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { connectNodes, dropShape, freshHome, newBlank } from './helpers'

test('SVG / PNG 成品不受当前视口裁剪，导出后画布视口不动', async ({ page }) => {
  await freshHome(page)
  await newBlank(page, 'flowchart')
  const nodes = page.locator('.react-flow__node')
  const width = page.viewportSize()!.width
  await dropShape(page, 'process', Math.round(width * 0.25), 335)
  await dropShape(page, 'process', Math.round(width * 0.78), 335)
  await expect(nodes).toHaveCount(2)
  for (const [i, label] of ['左边节点', '右边节点'].entries()) {
    await nodes.nth(i).dblclick()
    const editor = page.locator('.ds-text-editor')
    await editor.fill(label)
    await editor.press('Enter')
  }
  await connectNodes(page, 0, 1, 'right', 'left')
  await expect(page.locator('.react-flow__edge')).toHaveCount(1)

  // 只用调试桥精确放置视口；建图、连线、导出均走用户界面。
  await page.evaluate(async () => {
    type Point = { x: number; y: number }
    const { rf } = (
      window as unknown as {
        __ds: {
          rf: {
            getNodes: () => Array<{ position: Point; data: { node: { text: string } } }>
            setViewport: (view: Point & { zoom: number }) => Promise<boolean>
          }
        }
      }
    ).__ds
    const target = rf.getNodes().find((node) => node.data.node.text === '右边节点')!
    const rect = document.querySelector('.react-flow')!.getBoundingClientRect()
    const zoom = 3
    await rf.setViewport({
      x: rect.width / 2 - (target.position.x + 70) * zoom,
      y: rect.height / 2 - (target.position.y + 28) * zoom,
      zoom,
    })
  })
  await expect(nodes).toHaveCount(1)
  await expect(nodes.first()).toContainText('右边节点')
  const viewport = page.locator('.react-flow__viewport')
  const before = await viewport.evaluate((el) => getComputedStyle(el).transform)

  for (const format of ['SVG', 'PNG']) {
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出', exact: true }).click()
    await page.getByRole('radio', { name: new RegExp(format) }).click()
    await page.getByRole('dialog').getByRole('button', { name: '导出', exact: true }).click()
    const body = await readFile((await (await download).path())!)
    if (format === 'SVG') {
      const content = await page.evaluate((xml) => {
        const doc = new DOMParser().parseFromString(xml, 'image/svg+xml')
        return {
          parseError: !!doc.querySelector('parsererror'),
          left: doc.documentElement.textContent?.includes('左边节点'),
          right: doc.documentElement.textContent?.includes('右边节点'),
          edges: doc.querySelectorAll('.react-flow__edge-path').length,
        }
      }, body.toString('utf8'))
      expect(content).toEqual({ parseError: false, left: true, right: true, edges: 1 })
    } else {
      expect(body.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
      const pixels = await page.evaluate(async (bytes) => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + bytes
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        // 两端 10–25% 的区域位于两个节点内部（排除中心连线及留白）。
        return [0.1, 0.75].map((start) => {
          const rgba = context.getImageData(
            Math.floor(canvas.width * start),
            Math.floor(canvas.height * 0.35),
            Math.floor(canvas.width * 0.15),
            Math.floor(canvas.height * 0.3),
          ).data
          let ink = 0
          for (let i = 0; i < rgba.length; i += 4) {
            if (Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) < 140 && rgba[i + 3] > 0) ink++
          }
          return ink
        })
      }, body.toString('base64'))
      expect(pixels[0]).toBeGreaterThan(30)
      expect(pixels[1]).toBeGreaterThan(30)
    }
    await expect(nodes).toHaveCount(1)
    expect(await viewport.evaluate((el) => getComputedStyle(el).transform)).toBe(before)
  }
})
