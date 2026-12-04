# Fourier Local

Aplicación Android para calcular aproximaciones de series de Fourier con entrada manual o lectura local de una fotografía. No requiere cuenta, servidor ni conexión a internet.

## Funciones

- Entrada manual de señales por tramos constantes o lineales, periodo y hasta 40 armónicos. Los tramos deben cubrir el periodo sin huecos ni traslapes.
- Cálculo analítico de coeficientes e integración exacta para las expresiones constantes o lineales introducidas.
- Guía didáctica con cálculo de áreas, valor promedio, definición de armónicos y desarrollo de las integrales seno/coseno para cada tramo y coeficiente.
- Captura con cámara o selección de imagen. La foto se reduce a un máximo de 640 píxeles por lado y se analiza en el dispositivo.
- Calibración de dos puntos del eje x y dos del eje y para aplicar periodo, origen, amplitud y unidades reales. Sin calibración se usan x = 0…1 e y = 0…1.
- Trazado de 96 muestras, coeficientes discretos, gráfica, pasos y almacenamiento local del historial y las fotos comprimidas.
- Historial limitado a los últimos 30 cálculos.

El detector funciona mejor con una sola curva de alto contraste, centrada y sin perspectiva. Cuadrículas marcadas, varias curvas u oclusiones pueden hacer que el trazado sea aproximado. La cámara y el historial no transmiten datos.

## Versión web

La versión web se publica automáticamente en [GitHub Pages](https://hassanarroyo04-byte.github.io/SERIES-DE-FOURIER/) al subir cambios a `main`. El análisis de imágenes y el historial permanecen en el almacenamiento local del navegador.

## Pruebas

```sh
npm test
```

## Compilar APK de depuración

Con JDK 17 y Android SDK Platform 35 instalados:

```powershell
.\gradlew.bat assembleDebug
```

La APK se genera en `app\build\outputs\apk\debug\app-debug.apk`.
