# ARClothes

Probador virtual de cuerpo completo en HTML, CSS y JavaScript. Incluye seis variantes de color de camisetas, pantalones y zapatos.

## Probar en local

Desde la raíz del repositorio, ejecuta `python3 -m http.server 3000` y abre `http://localhost:3000`. El navegador permite la cámara en localhost y en sitios HTTPS. Vercel sirve directamente los archivos estáticos desde la raíz.

- El modo demo aplica las prendas sobre una fotografía y conserva las sombras y los pliegues de la tela.
- Para el modo en vivo, abre **Guía de cámara**, imprime la hoja de marcadores y coloca cada ficha en la ropa según su etiqueta. Usa una cámara fija y deja espacio para que se vea tu cuerpo entero de frente. Los marcadores de las mangas son opcionales y ayudan a ajustar las mangas al mover los brazos.
- La cámara solo requiere permiso de video. El reconocimiento y la composición ocurren en el navegador, sin modelos de IA, cuentas ni llamadas a APIs de procesamiento.
- Esta versión usa mallas 2D y admite poses frontales con movimientos moderados. Mantén los marcadores a la vista. Los giros amplios, las oclusiones de brazos y los cambios grandes de silueta quedan fuera del ajuste de esta versión.

## Créditos

- Demostración y texturas adaptadas de [MART PRODUCTION, vía Pexels](https://www.pexels.com/photo/a-man-wearing-a-plain-white-shirt-and-denim-pants-8217535/), bajo la [licencia de Pexels](https://www.pexels.com/license/).
- Seguimiento con [js-aruco2 2.0.0](https://www.npmjs.com/package/js-aruco2). Código y licencia en `assets/vendor/`.
- DM Sans y Manrope se sirven localmente. Sus licencias SIL Open Font License están en `assets/vendor/`.
