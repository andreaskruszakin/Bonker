# api/motion.spec.ts > a CSS transition is measured to a hundredth of a pixel, and its curve comes back

tests/api/motion.spec.ts:12 in chromium, failed

## Error

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 400
Received: 427

  17 |   expect(moves).toHaveLength(1)
  18 |   expect(moves[0]).toMatchObject({ property: 'x', from: 0, start: 0 })
> 19 |   expect(moves[0]!.duration).toBe(400)
     |                              ^
  20 |   expect(moves[0]!.curve.css).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
  21 |   expect(declared).toEqual([{ name: 'transform', delay: 0, duration: 400, iterations: 1, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }])
```