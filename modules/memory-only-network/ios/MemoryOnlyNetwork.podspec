Pod::Spec.new do |s|
  s.name           = 'MemoryOnlyNetwork'
  s.version        = '1.0.0'
  s.summary        = 'Keeps network replies off the disk'
  s.license        = 'UNLICENSED'
  s.author         = 'BitCup'
  s.homepage       = 'https://github.com/Radikahn/bitcup'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end
